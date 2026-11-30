'use strict';

/**
 * Submit flow for POST /api/applications (and re-evaluation after POST /api/applications/:id/documents).
 *
 *  validate (R1, R4 -> 400)
 *  -> uploads: compare confirmed fields with the AI extraction -> EXTRACTION_CORRECTED / MANUAL_ENTRY
 *  -> rules R2–R8 (R8 = detectSuspiciousInput over the fields + extracted other_text)
 *  -> R2/R3/R5/R7 failed: RULE_FAILED, stop (no lookup, no AI comparison)
 *  -> existing customer: exact PAN + DOB (EXISTING_CUSTOMER) else similar name + DOB (POSSIBLE_EXISTING_CUSTOMER)
 *  -> NAME_MISMATCH / ADDRESS_MISMATCH between application and ID document
 *  -> compareRecords: DOCUMENT if mismatch, ADDRESS_PROOF if given, EXISTING_CUSTOMER per candidate (max 3),
 *     untrusted = suspicious input; any ai_available false -> AI_UNAVAILABLE
 *  -> save application + AI results + link uploads in one transaction
 *  -> AUTO_PASSED only if no tag other than MANUAL_ENTRY, else NEEDS_REVIEW
 */
const { applicationInputSchema, documentsInputSchema, parseOrThrow, isUuid } = require('../validation/schemas');
const { runRules, summarizeRules } = require('../rules');
const { REASON_TAGS, CUSTOMER_MESSAGES } = require('../constants');
const { validationError, notFound } = require('../errors');
const { maskAadhaar } = require('./masking');
const { comparable, sameText } = require('./text');

const MAX_EXISTING_CANDIDATES = 3;
const DOCUMENT_FIELDS = ['doc_type', 'name', 'dob', 'address', 'id_number'];
const ADDRESS_PROOF_FIELDS = ['doc_type', 'name', 'address', 'date'];

const orderTags = (tags) => REASON_TAGS.filter((t) => tags.has(t));
const statusFor = (tags) => (tags.every((t) => t === 'MANUAL_ENTRY') ? 'AUTO_PASSED' : 'NEEDS_REVIEW');

/** Backend masks Aadhaar again even if the customer typed the full number. */
function normalizeInput(input) {
  const document = { ...input.document };
  if (document.doc_type === 'AADHAAR' && document.id_number) document.id_number = maskAadhaar(document.id_number);
  return { ...input, document, address_proof: input.address_proof || null };
}

async function resolveUpload(repo, fileId, expectedPurpose, field, applicationId) {
  if (!fileId) return null;
  const upload = await repo.getUpload(fileId);
  if (!upload) throw validationError(`${field}.file_id was not found. Please upload the file again.`);
  if (upload.purpose !== expectedPurpose) {
    throw validationError(`${field}.file_id was uploaded as ${upload.purpose}, not ${expectedPurpose}.`);
  }
  if (upload.application_id && upload.application_id !== applicationId) {
    throw validationError(`${field}.file_id has already been used in another application.`);
  }
  return upload;
}

/** Extraction worked and was readable, so the customer's confirmed values can be compared with it. */
function extractionUsable(upload) {
  const e = upload.extracted;
  return Boolean(upload.extraction_valid && e && e.ai_available === true && e.readability !== 'unreadable');
}

/** Fields where the AI read a value and the customer confirmed a different one. */
function correctedFields(confirmed, extracted, fields) {
  return fields.filter((field) => {
    const read = extracted[field];
    if (read === null || read === undefined || String(read).trim() === '') return false;
    return comparable(read) !== comparable(confirmed[field]);
  });
}

/** Work out tags, rule results, matches and AI results for an input. Reads only; saves nothing. */
async function evaluate(ctx, input, { applicationId = null } = {}) {
  const { repo, ai } = ctx;
  const { application, document, address_proof: addressProof } = input;
  const tags = new Set();

  // 1. Uploads: compare confirmed details with what the AI extracted.
  const docUpload = await resolveUpload(repo, document.file_id, 'ID_DOCUMENT', 'document', applicationId);
  const proofUpload = addressProof
    ? await resolveUpload(repo, addressProof.file_id, 'ADDRESS_PROOF', 'address_proof', applicationId)
    : null;

  const links = [];
  const extractedTexts = [];
  const pairs = [[document, docUpload, DOCUMENT_FIELDS]];
  if (addressProof) pairs.push([addressProof, proofUpload, ADDRESS_PROOF_FIELDS]);
  for (const [confirmed, upload, fields] of pairs) {
    if (!upload) {
      tags.add('MANUAL_ENTRY');
      continue;
    }
    const otherText = upload.extracted && upload.extracted.other_text;
    if (typeof otherText === 'string' && otherText.trim()) extractedTexts.push(otherText);
    if (!extractionUsable(upload)) {
      tags.add('MANUAL_ENTRY');
      links.push({ file_id: upload.id, corrected_fields: [] });
      continue;
    }
    const corrected = correctedFields(confirmed, upload.extracted, fields);
    if (corrected.length) tags.add('EXTRACTION_CORRECTED');
    links.push({ file_id: upload.id, corrected_fields: corrected });
  }

  // 2. Rules (R8 runs over the confirmed fields and any extracted other_text).
  const ruleResults = runRules(input, {
    now: ctx.now(),
    detectSuspiciousInput: ai.detectSuspiciousInput,
    extractedTexts,
  });
  const summary = summarizeRules(ruleResults);
  if (summary.anyFailed) tags.add('RULE_FAILED');
  if (summary.suspicious) tags.add('SUSPICIOUS_INPUT');

  let matchedCustomerId = null;
  const aiCalls = [];

  if (!summary.aiBlocked) {
    // 3. Existing customer: exact first (R9), then similar (R10).
    let candidates = [];
    const exact = await repo.findCustomerByPanAndDob(application.pan, application.dob);
    if (exact) {
      tags.add('EXISTING_CUSTOMER');
      matchedCustomerId = exact.id;
    } else {
      candidates = (await repo.findSimilarCustomers(application.name, application.dob)).slice(0, MAX_EXISTING_CANDIDATES);
      if (candidates.length) {
        tags.add('POSSIBLE_EXISTING_CUSTOMER');
        matchedCustomerId = candidates[0].id;
      }
    }

    // 4. Name / address mismatch between the application and the ID document.
    const nameMismatch = !sameText(application.name, document.name);
    const addressMismatch = Boolean(document.address && document.address.trim()) && !sameText(application.address, document.address);
    if (nameMismatch) tags.add('NAME_MISMATCH');
    if (addressMismatch) tags.add('ADDRESS_MISMATCH');

    // 5. AI comparisons. Minimal fields only: no ID numbers, no DOB values.
    const resultOf = (id) => ruleResults.find((r) => r.id === id).result;
    const base = { application: { name: application.name, address: application.address }, untrusted: summary.suspicious };

    if (nameMismatch || addressMismatch) {
      aiCalls.push({
        compared_with: 'DOCUMENT',
        request: {
          ...base,
          compared_record: { type: 'DOCUMENT', doc_type: document.doc_type, name: document.name, address: document.address || null, date: null },
          rule_results: { dob_match: resultOf('R3') === 'pass' },
        },
      });
    }
    if (addressProof) {
      tags.add('ADDRESS_PROOF');
      aiCalls.push({
        compared_with: 'ADDRESS_PROOF',
        request: {
          ...base,
          compared_record: {
            type: 'ADDRESS_PROOF',
            doc_type: addressProof.doc_type,
            name: addressProof.name,
            address: addressProof.address,
            date: addressProof.date,
          },
          rule_results: {
            dob_match: resultOf('R3') === 'pass',
            address_proof_type_accepted: resultOf('R6') === 'pass',
            bill_recent_enough: resultOf('R7') !== 'fail',
          },
        },
      });
    }
    for (const c of candidates) {
      aiCalls.push({
        compared_with: 'EXISTING_CUSTOMER',
        request: {
          ...base,
          compared_record: { type: 'EXISTING_CUSTOMER', doc_type: null, name: c.name, address: c.address, date: null },
          // Same DOB is guaranteed by the lookup; PAN is compared here so the AI never sees it.
          rule_results: { dob_match: true, pan_match: c.pan ? c.pan === application.pan : null },
        },
      });
    }

    const results = await Promise.all(aiCalls.map((call) => ai.compareRecords(call.request)));
    results.forEach((result, i) => {
      aiCalls[i].result = result;
      if (!result.ai_available) tags.add('AI_UNAVAILABLE');
    });
  }

  return {
    ruleResults,
    suspicious: summary.suspicious,
    tags: orderTags(tags),
    matchedCustomerId,
    aiCalls,
    links,
  };
}

async function saveEvaluationDetails(tx, applicationId, evaluation) {
  for (const call of evaluation.aiCalls) {
    await tx.saveAiResult(applicationId, call.compared_with, call.result);
  }
  for (const link of evaluation.links) {
    const linked = await tx.linkUploadToApplication(link.file_id, applicationId, link.corrected_fields);
    if (!linked) throw validationError('An uploaded file has already been used in another application.');
  }
}

/** POST /api/applications -> { id, status, customer_message } */
async function submitApplication(ctx, body) {
  const input = normalizeInput(parseOrThrow(applicationInputSchema, body));
  const evaluation = await evaluate(ctx, input);
  const status = statusFor(evaluation.tags);
  const customerMessage = CUSTOMER_MESSAGES[status];

  const saved = await ctx.repo.transaction(async (tx) => {
    const app = await tx.saveApplication({
      name: input.application.name,
      dob: input.application.dob,
      address: input.application.address,
      pan: input.application.pan,
      document: input.document,
      address_proof: input.address_proof,
      rule_results: evaluation.ruleResults,
      suspicious_input: evaluation.suspicious,
      reason_tags: evaluation.tags,
      matched_customer_id: evaluation.matchedCustomerId,
      status,
      customer_message: customerMessage,
    });
    await saveEvaluationDetails(tx, app.id, evaluation);
    return app;
  });

  return { id: saved.id, status: saved.status, customer_message: saved.customer_message };
}

/** GET /api/applications/:id -> { id, status, customer_message } */
async function getApplicationStatus(ctx, id) {
  const app = isUuid(id) ? await ctx.repo.getApplication(id) : null;
  if (!app) throw notFound('Application not found.');
  return { id: app.id, status: app.status, customer_message: app.customer_message };
}

/**
 * POST /api/applications/:id/documents -> { id, status }
 * Only after staff asked for more information. Re-runs the whole evaluation; always back to NEEDS_REVIEW.
 */
async function resubmitDocuments(ctx, id, body) {
  const app = isUuid(id) ? await ctx.repo.getApplication(id) : null;
  if (!app) throw notFound('Application not found.');
  const update = parseOrThrow(documentsInputSchema, body);
  if (app.status !== 'INFO_REQUESTED') {
    throw validationError('Documents can only be sent after we ask you for more information.');
  }

  const input = normalizeInput({
    application: { name: app.name, dob: app.dob, address: app.address, pan: app.pan },
    document: update.document || app.document,
    address_proof: update.address_proof !== undefined ? update.address_proof : app.address_proof,
  });
  const evaluation = await evaluate(ctx, input, { applicationId: app.id });
  const status = 'NEEDS_REVIEW';

  await ctx.repo.transaction(async (tx) => {
    const updated = await tx.updateApplication(
      app.id,
      {
        document: input.document,
        address_proof: input.address_proof,
        rule_results: evaluation.ruleResults,
        suspicious_input: evaluation.suspicious,
        reason_tags: evaluation.tags,
        matched_customer_id: evaluation.matchedCustomerId,
        status,
        customer_message: CUSTOMER_MESSAGES.NEEDS_REVIEW,
      },
      { whereStatus: 'INFO_REQUESTED' }
    );
    if (!updated) throw validationError('Documents can only be sent after we ask you for more information.');
    await saveEvaluationDetails(tx, app.id, evaluation);
  });

  return { id: app.id, status };
}

module.exports = { submitApplication, getApplicationStatus, resubmitDocuments, evaluate, correctedFields, MAX_EXISTING_CANDIDATES };
