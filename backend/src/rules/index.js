'use strict';

/**
 * Deterministic KYC rules (docs/02-design.md Section 6). PURE: no DB, no AI calls, no clock.
 *   - `now` is passed in so tests can use a fixed date.
 *   - R8 uses the injected `detectSuspiciousInput` (synchronous, deterministic, from the ai package).
 * R1 (required fields) and R4 (PAN format) are enforced by validation (400), not here.
 */
const { ID_DOC_TYPES, UTILITY_BILL_TYPES, ACCEPTED_ADDRESS_PROOF_TYPES } = require('../constants');
const { toDateString, ageOn, subtractMonths } = require('../validation/dates');

const MIN_AGE = 18;
const MAX_BILL_AGE_MONTHS = 2;

// A failure of one of these sends the case straight to staff; the AI comparison is not called.
const AI_BLOCKING_RULES = ['R2', 'R3', 'R5', 'R7'];

const label = (docType) => String(docType).toLowerCase().replace(/_/g, ' ');
const result = (id, name, outcome, detail) => ({ id, name, result: outcome, detail });

function checkMinimumAge(application, today) {
  const name = 'Minimum age';
  if (application.dob > today) return result('R2', name, 'fail', 'Date of birth is in the future');
  const age = ageOn(application.dob, today);
  return age >= MIN_AGE
    ? result('R2', name, 'pass', `Applicant is ${age} years old`)
    : result('R2', name, 'fail', `Applicant is ${age} years old; the minimum age is ${MIN_AGE}`);
}

function checkDobMatch(application, document) {
  const name = 'DOB match';
  if (!document.dob) return result('R3', name, 'fail', 'The ID document has no date of birth');
  return application.dob === document.dob
    ? result('R3', name, 'pass', 'DOB matches the document')
    : result('R3', name, 'fail', 'DOB on the application does not match the DOB on the ID document');
}

function checkIdDocumentType(document) {
  const name = 'ID document type';
  return ID_DOC_TYPES.includes(document.doc_type)
    ? result('R5', name, 'pass', `${document.doc_type} is an accepted identity document`)
    : result('R5', name, 'fail', `${label(document.doc_type)} is not an accepted identity document`);
}

function checkAddressProofType(addressProof) {
  const name = 'Address proof type';
  if (!addressProof) return result('R6', name, 'skip', 'No address proof given');
  return ACCEPTED_ADDRESS_PROOF_TYPES.includes(addressProof.doc_type)
    ? result('R6', name, 'pass', `${label(addressProof.doc_type)} is an accepted proof of address`)
    : result('R6', name, 'fail', `${label(addressProof.doc_type)} is not an accepted proof of address`);
}

function checkUtilityBillAge(addressProof, today) {
  const name = 'Utility bill age';
  if (!addressProof) return result('R7', name, 'skip', 'No address proof given');
  if (!UTILITY_BILL_TYPES.includes(addressProof.doc_type)) {
    return result('R7', name, 'skip', 'Address proof is not a utility bill');
  }
  if (addressProof.date > today) return result('R7', name, 'fail', 'Bill date is in the future');
  const oldestAllowed = subtractMonths(today, MAX_BILL_AGE_MONTHS);
  return addressProof.date >= oldestAllowed
    ? result('R7', name, 'pass', `Bill is dated ${addressProof.date}, within two months`)
    : result('R7', name, 'fail', `Bill is dated ${addressProof.date}, more than two months old`);
}

function checkSuspiciousInput(input, detectSuspiciousInput, extractedTexts) {
  const name = 'Suspicious input';
  if (typeof detectSuspiciousInput !== 'function') {
    return result('R8', name, 'skip', 'Suspicious-input check is not available');
  }
  let check;
  try {
    check = detectSuspiciousInput({
      application: input.application,
      document: input.document,
      address_proof: input.address_proof,
      extracted_text: extractedTexts,
    });
  } catch {
    check = null;
  }
  if (!check || typeof check.suspicious !== 'boolean') {
    return result('R8', name, 'skip', 'Suspicious-input check returned no result');
  }
  if (!check.suspicious) return result('R8', name, 'pass', 'No instruction-like text found');
  const matches = Array.isArray(check.matches) ? check.matches.slice(0, 5).map((m) => String(m).slice(0, 80)) : [];
  return result(
    'R8',
    name,
    'flag',
    `Instruction-like text found${matches.length ? `: ${matches.map((m) => `"${m}"`).join(', ')}` : ''}`
  );
}

/**
 * Run rules R2, R3, R5, R6, R7, R8.
 * @param {{ application, document, address_proof }} input  validated application input
 * @param {{ now: Date, detectSuspiciousInput?: Function, extractedTexts?: string[] }} options
 * @returns {Array<{ id, name, result: 'pass'|'fail'|'flag'|'skip', detail }>}
 */
function runRules(input, { now, detectSuspiciousInput, extractedTexts = [] } = {}) {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    throw new TypeError('runRules needs options.now (a valid Date)');
  }
  const today = toDateString(now);
  const addressProof = input.address_proof || null;
  return [
    checkMinimumAge(input.application, today),
    checkDobMatch(input.application, input.document),
    checkIdDocumentType(input.document),
    checkAddressProofType(addressProof),
    checkUtilityBillAge(addressProof, today),
    checkSuspiciousInput(input, detectSuspiciousInput, extractedTexts),
  ];
}

/** Summarise rule results for routing. */
function summarizeRules(ruleResults) {
  const failed = ruleResults.filter((r) => r.result === 'fail').map((r) => r.id);
  return {
    failed,
    anyFailed: failed.length > 0,
    aiBlocked: failed.some((id) => AI_BLOCKING_RULES.includes(id)),
    suspicious: ruleResults.some((r) => r.id === 'R8' && r.result === 'flag'),
  };
}

module.exports = { runRules, summarizeRules, AI_BLOCKING_RULES, MIN_AGE, MAX_BILL_AGE_MONTHS };
