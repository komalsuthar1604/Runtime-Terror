'use strict';

/**
 * kyc-ai — public interface (docs/build-contract.md Section 8).
 *
 *   extractDocument({ buffer, mime_type, purpose })  -> ExtractionResult   (never throws, 20 s timeout)
 *   detectSuspiciousInput(anyObject)                 -> { suspicious, matches } (sync, no AI)
 *   compareRecords({ application, compared_record, rule_results, untrusted }) -> AIResult (never throws, 10 s timeout)
 *   validateAiOutput(obj)                            -> { valid, errors }
 *
 * Mode: AI_MODE=real uses Gemini; anything else (default), or a missing GEMINI_API_KEY, uses the mock.
 * The package does not load .env itself — the backend (or eval script) does.
 */

const { detectSuspiciousInput } = require('./suspicious');
const { validateAiOutput, validateExtraction, comparisonResponseSchema } = require('./schema');
const { buildSystemInstruction, buildUserPrompt } = require('./prompt');
const { compareRecordsMock } = require('./mock');
const extract = require('./extract');
const gemini = require('./gemini');

const COMPARE_TIMEOUT_MS = 10000;
const EXTRACT_TIMEOUT_MS = extract.EXTRACTION_TIMEOUT_MS;

function useMock() {
  return (process.env.AI_MODE || 'mock').trim().toLowerCase() !== 'real' || !gemini.isConfigured();
}

function unavailable(reason, isMock) {
  return { ai_available: false, reason, is_mock: isMock };
}

/** Resolves with the task result, or with `onTimeout` after ms. Never rejects. */
function withTimeout(promiseFactory, ms, onTimeout) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(onTimeout), ms);
  });
  const task = Promise.resolve()
    .then(promiseFactory)
    .catch(() => ({ __error: true }));
  return Promise.race([task, timeout]).finally(() => clearTimeout(timer));
}

// ---------- extractDocument ----------

async function extractDocument(params) {
  const isMock = useMock();
  try {
    const { buffer, mime_type, purpose } = params || {};
    if (isMock) {
      const data = extract.postProcess(extract.extractMock({ buffer, mime_type, purpose }));
      const result = { ai_available: true, ...data, model_name: 'mock', is_mock: true };
      return validateExtraction(result).valid ? result : unavailable('invalid_output', true);
    }

    const TIMEOUT = { ok: false, reason: 'timeout' };
    const res = await withTimeout(() => extract.extractReal({ buffer, mime_type, purpose }), EXTRACT_TIMEOUT_MS, TIMEOUT);
    if (!res || res.__error) return unavailable('service_error', false);
    if (!res.ok) return unavailable(res.reason || 'service_error', false);

    const data = extract.postProcess(res.data || {});
    const result = { ai_available: true, ...data, model_name: res.model_name || gemini.modelName(), is_mock: false };
    return validateExtraction(result).valid ? result : unavailable('invalid_output', false);
  } catch (_) {
    return unavailable('internal_error', isMock);
  }
}

// ---------- compareRecords ----------

/** Copy of the input with only the allowed fields (no pan / id_number / account numbers). */
function stripIdNumbers(input) {
  const app = (input && input.application) || {};
  const rec = (input && input.compared_record) || {};
  const rules = (input && input.rule_results) || {};
  return {
    application: { name: app.name, address: app.address },
    compared_record: { type: rec.type, doc_type: rec.doc_type, name: rec.name, address: rec.address, date: rec.date },
    rule_results: { ...rules },
    untrusted: input && input.untrusted === true,
  };
}

function finalise(output, { modelName, isMock, untrusted }) {
  const result = {
    ai_available: true,
    suggestion: output.suggestion,
    confidence: output.confidence,
    differences: output.differences,
    document_category: output.document_category,
    needs_staff_review: output.needs_staff_review,
    customer_message_draft: output.customer_message_draft,
    model_name: modelName,
    is_mock: isMock,
    untrusted,
  };
  if (untrusted) {
    // Input contained instruction-like text: the suggestion cannot be relied on.
    result.needs_staff_review = true;
    result.confidence = 'low';
  }
  return result;
}

async function compareRecords(input) {
  const isMock = useMock();
  try {
    const safe = stripIdNumbers(input);
    // Defence in depth: also run the R8 check here on what would be compared.
    const untrusted = safe.untrusted ||
      detectSuspiciousInput({ application: safe.application, compared_record: safe.compared_record }).suspicious;

    if (isMock) {
      const out = compareRecordsMock(safe);
      const result = finalise(out, { modelName: out.model_name, isMock: true, untrusted });
      return validateAiOutput(result).valid ? result : unavailable('invalid_output', true);
    }

    const TIMEOUT = { ok: false, reason: 'timeout' };
    const res = await withTimeout(
      () => gemini.generateJson({
        systemInstruction: buildSystemInstruction(),
        contents: buildUserPrompt(safe),
        responseSchema: comparisonResponseSchema,
        timeoutMs: COMPARE_TIMEOUT_MS,
        validate: validateAiOutput,
      }),
      COMPARE_TIMEOUT_MS,
      TIMEOUT,
    );
    if (!res || res.__error) return unavailable('service_error', false);
    if (!res.ok) return unavailable(res.reason || 'service_error', false);
    if (!validateAiOutput(res.data).valid) return unavailable('invalid_output', false);

    const result = finalise(res.data, { modelName: res.model_name || gemini.modelName(), isMock: false, untrusted });
    // Guard against the rules: a failed DOB rule, or a different PAN on an existing record,
    // can never produce "likely_same". The rule results also fix the address-proof category.
    const rules = safe.rule_results;
    if (result.suggestion === 'likely_same' && (rules.dob_match === false || rules.pan_match === false)) {
      result.suggestion = rules.pan_match === false ? 'likely_different' : 'uncertain';
      result.confidence = rules.pan_match === false ? 'medium' : 'low';
      result.needs_staff_review = true;
    }
    if (safe.compared_record.type === 'ADDRESS_PROOF' && rules.address_proof_type_accepted === false) {
      result.document_category = 'not_accepted';
      result.needs_staff_review = true;
    }
    return validateAiOutput(result).valid ? result : unavailable('invalid_output', false);
  } catch (_) {
    return unavailable('internal_error', isMock);
  }
}

module.exports = {
  extractDocument,
  detectSuspiciousInput,
  compareRecords,
  validateAiOutput,
  // extra helpers (not part of the contract, useful for tests/eval)
  validateExtraction,
  _internal: { stripIdNumbers, useMock, COMPARE_TIMEOUT_MS, EXTRACT_TIMEOUT_MS },
};
