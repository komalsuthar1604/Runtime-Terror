'use strict';

/**
 * Staff review: queue, case detail and decisions (docs/build-contract.md Sections 5–7).
 * Review responses never contain full PAN / Aadhaar / account numbers or file storage paths.
 */
const { caseListQuerySchema, decisionInputSchema, parseOrThrow, isUuid } = require('../validation/schemas');
const { DECISION_STATUS } = require('../constants');
const { validationError, notFound } = require('../errors');
const { maskPan, maskIdNumber, maskExtracted } = require('./masking');

// Simulated staff login: every decision is recorded under this demo reviewer name.
const DEMO_REVIEWER = 'staff-demo';

/**
 * Did the staff decision agree with the latest available AI result? null when there was none.
 *  APPROVE / REACTIVATE agree with likely_same / possibly_same.
 *  REJECT / REQUEST_INFO agree with likely_different / uncertain, or when the AI said needs_staff_review.
 */
function agreedWithAi(decision, aiResult) {
  if (!aiResult || !aiResult.ai_available) return null;
  if (decision === 'APPROVE' || decision === 'REACTIVATE') {
    return ['likely_same', 'possibly_same'].includes(aiResult.suggestion);
  }
  return ['likely_different', 'uncertain'].includes(aiResult.suggestion) || aiResult.needs_staff_review === true;
}

async function loadApplication(repo, id) {
  const app = isUuid(id) ? await repo.getApplication(id) : null;
  if (!app) throw notFound('Case not found.');
  return app;
}

/** GET /api/review/cases -> { cases: [CaseSummary] } */
async function listCases(ctx, query) {
  const { status } = parseOrThrow(caseListQuerySchema, query || {});
  return { cases: await ctx.repo.listCases(status) };
}

const stripInternal = ({ id, created_at, ...aiResult }) => aiResult; // eslint-disable-line no-unused-vars

/** GET /api/review/cases/:id -> CaseDetail */
async function getCaseDetail(ctx, id) {
  const { repo } = ctx;
  const app = await loadApplication(repo, id);
  const [aiResults, decisions, uploads, customer] = await Promise.all([
    repo.listAiResults(app.id),
    repo.listDecisions(app.id),
    repo.listUploadsForApplication(app.id),
    app.matched_customer_id ? repo.getCustomer(app.matched_customer_id) : null,
  ]);
  const accounts = customer ? await repo.getAccounts(customer.id) : [];
  const doc = app.document || {};
  const proof = app.address_proof;

  return {
    id: app.id,
    status: app.status,
    created_at: app.created_at,
    application: { name: app.name, dob: app.dob, address: app.address, pan: maskPan(app.pan) },
    document: {
      doc_type: doc.doc_type,
      name: doc.name,
      dob: doc.dob || '',
      address: doc.address || '',
      id_number: maskIdNumber(doc.doc_type, doc.id_number) || '',
    },
    address_proof: proof
      ? { doc_type: proof.doc_type, name: proof.name, address: proof.address, date: proof.date, text: proof.text || '' }
      : null,
    rule_results: app.rule_results,
    suspicious_input: app.suspicious_input,
    reason_tags: app.reason_tags,
    matched_customer: customer
      ? {
          customer_id: customer.customer_code,
          name: customer.name,
          dob: customer.dob,
          address: customer.address,
          pan_masked: customer.pan ? maskPan(customer.pan) : null,
          accounts, // stored masked only (DB check constraint)
        }
      : null,
    files: uploads.map((u) => ({
      file_id: u.id,
      purpose: u.purpose,
      original_name: u.original_name,
      mime_type: u.mime_type,
      extracted: maskExtracted(u.extracted),
      corrected_fields: u.corrected_fields,
      is_mock: u.is_mock,
    })),
    ai_results: aiResults.map(stripInternal),
    decisions: decisions.map((d) => ({
      decision: d.decision,
      reason: d.reason,
      agreed_with_ai: d.agreed_with_ai,
      created_at: d.created_at,
    })),
  };
}

/** POST /api/review/cases/:id/decision -> { id, status } */
async function recordDecision(ctx, id, body) {
  const { repo } = ctx;
  const app = await loadApplication(repo, id);
  const input = parseOrThrow(decisionInputSchema, body);
  if (app.status !== 'NEEDS_REVIEW') throw validationError('This case is not waiting for a review decision.');

  const latestAi = (await repo.listAiResults(app.id)).filter((r) => r.ai_available).pop() || null;
  const agreed = agreedWithAi(input.decision, latestAi);
  if (agreed === false && !input.reason) {
    throw validationError('reason: give a reason when your decision differs from the AI suggestion');
  }

  const status = DECISION_STATUS[input.decision];
  await repo.transaction(async (tx) => {
    const updated = await tx.updateApplication(
      app.id,
      { status, customer_message: input.customer_message },
      { whereStatus: 'NEEDS_REVIEW' }
    );
    if (!updated) throw validationError('This case is not waiting for a review decision.');
    await tx.saveDecision({
      application_id: app.id,
      reviewer: DEMO_REVIEWER,
      decision: input.decision,
      reason: input.reason,
      agreed_with_ai: agreed,
      final_customer_message: input.customer_message,
    });
  });
  return { id: app.id, status };
}

module.exports = { listCases, getCaseDetail, recordDecision, agreedWithAi, DEMO_REVIEWER };
