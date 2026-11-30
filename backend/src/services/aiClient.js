'use strict';

/**
 * The only place the backend touches the ai/ package (docs/build-contract.md Section 8).
 *
 * loadAiPackage(): require('<repo>/ai'); if it is missing or broken, fall back to stubs so the
 *   backend keeps working (extraction/comparison -> ai_available false, R8 check unavailable).
 * wrapAi(raw): guards every call the backend makes, whatever the package does:
 *   - timeouts (extract 25 s, compare 15 s) and try/catch -> { ai_available: false, reason }
 *   - output checked against the contract shape (unknown keys dropped); invalid -> 'invalid_output'
 *   - Aadhaar numbers in extractions masked again to XXXX-XXXX-1234
 *   - untrusted input -> result always untrusted: true, needs_staff_review: true
 */
const path = require('path');
const { lenient } = require('../validation/aiSchemas');
const { maskAadhaar } = require('./masking');

const AI_PACKAGE_PATH = path.resolve(__dirname, '../../../ai');
const TIMEOUTS = { extractMs: 25_000, compareMs: 15_000 };
const REQUIRED_FUNCTIONS = ['extractDocument', 'detectSuspiciousInput', 'compareRecords'];

const unavailable = (reason, isMock = false) => ({ ai_available: false, reason, is_mock: Boolean(isMock) });

function createStubAi(reason = 'ai_package_missing') {
  return {
    extractDocument: async () => unavailable(reason),
    detectSuspiciousInput: () => ({ suspicious: false, matches: [] }),
    compareRecords: async () => unavailable(reason),
    isStub: true,
    stubReason: reason,
  };
}

function loadAiPackage(packagePath = AI_PACKAGE_PATH, { log = console } = {}) {
  let pkg;
  try {
    pkg = require(packagePath);
  } catch (err) {
    const missing = err && err.code === 'MODULE_NOT_FOUND' && String(err.message).includes(packagePath);
    const reason = missing ? 'ai_package_missing' : 'ai_package_failed_to_load';
    log.warn(`[ai] AI package not loaded (${reason}${missing ? '' : `: ${err.message}`}); using stubs.`);
    return createStubAi(reason);
  }
  const missingFns = REQUIRED_FUNCTIONS.filter((fn) => typeof (pkg && pkg[fn]) !== 'function');
  if (missingFns.length) {
    log.warn(`[ai] AI package is missing ${missingFns.join(', ')}; using stubs.`);
    return createStubAi('ai_package_incomplete');
  }
  return pkg;
}

function withTimeout(fn, ms) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(unavailable('timeout')), ms);
  });
  return Promise.race([Promise.resolve().then(fn), timeout]).finally(() => clearTimeout(timer));
}

function sanitizeExtraction(output) {
  const parsed = lenient.extractionResult.safeParse(output);
  if (!parsed.success) return unavailable('invalid_output', output && output.is_mock);
  const result = parsed.data;
  if (!result.ai_available) return result;
  const idNumber = result.id_number;
  if (idNumber && (result.doc_type === 'AADHAAR' || /^\d{4}[\s-]?\d{4}[\s-]?\d{4}$/.test(idNumber.trim()))) {
    result.id_number = maskAadhaar(idNumber);
  }
  return result;
}

function sanitizeComparison(output, untrusted) {
  const parsed = lenient.aiResult.safeParse(output);
  if (!parsed.success) return unavailable('invalid_output', output && output.is_mock);
  const result = parsed.data;
  if (result.ai_available && untrusted) {
    result.untrusted = true;
    result.needs_staff_review = true;
  }
  return result;
}

function wrapAi(raw, { timeouts = TIMEOUTS } = {}) {
  const isStub = Boolean(raw && raw.isStub);

  async function extractDocument({ buffer, mime_type, purpose }) {
    try {
      const output = await withTimeout(() => raw.extractDocument({ buffer, mime_type, purpose }), timeouts.extractMs);
      return sanitizeExtraction(output);
    } catch {
      return unavailable('extraction_error');
    }
  }

  async function compareRecords(request) {
    try {
      const output = await withTimeout(() => raw.compareRecords(request), timeouts.compareMs);
      return sanitizeComparison(output, Boolean(request && request.untrusted));
    } catch {
      return unavailable('comparison_error');
    }
  }

  // Returns null when the check cannot run, so rule R8 reports "skip" instead of a false "pass".
  function detectSuspiciousInput(anyObject) {
    try {
      const parsed = lenient.suspiciousResult.safeParse(raw.detectSuspiciousInput(anyObject));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  return {
    extractDocument,
    compareRecords,
    // With the stubs there is no real check: give the rules no detector (R8 -> skip).
    detectSuspiciousInput: isStub ? undefined : detectSuspiciousInput,
    isStub,
    stubReason: isStub ? raw.stubReason : null,
  };
}

module.exports = { loadAiPackage, createStubAi, wrapAi, AI_PACKAGE_PATH, TIMEOUTS };
