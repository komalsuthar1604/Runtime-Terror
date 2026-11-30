'use strict';

/**
 * Output formats (docs/build-contract.md Section 8, docs/02-design.md Section 7.6):
 * - Gemini responseSchemas (OpenAPI-subset `Schema` objects; type names match @google/genai `Type`)
 * - validators that check every field and enum value.
 */

const ID_DOC_TYPES = ['PAN', 'AADHAAR', 'PASSPORT', 'VOTER_ID', 'DRIVING_LICENCE'];
const ADDRESS_PROOF_TYPES = [
  'ELECTRICITY_BILL', 'WATER_BILL', 'GAS_BILL', 'TELEPHONE_BILL', 'PROPERTY_TAX_RECEIPT',
  'PENSION_ORDER', 'EMPLOYER_LETTER', 'RENT_AGREEMENT', 'OTHER',
];
const DOC_TYPES = [...ID_DOC_TYPES, ...ADDRESS_PROOF_TYPES];
const ACCEPTED_ADDRESS_PROOF_TYPES = [
  'ELECTRICITY_BILL', 'WATER_BILL', 'GAS_BILL', 'TELEPHONE_BILL', 'PROPERTY_TAX_RECEIPT',
  'PENSION_ORDER', 'EMPLOYER_LETTER',
];
const COMPARED_RECORD_TYPES = ['DOCUMENT', 'ADDRESS_PROOF', 'EXISTING_CUSTOMER'];

const SUGGESTIONS = ['likely_same', 'possibly_same', 'likely_different', 'uncertain'];
const CONFIDENCES = ['high', 'medium', 'low'];
const DOCUMENT_CATEGORIES = ['accepted', 'not_accepted', 'not_applicable'];
const READABILITY = ['clear', 'partly_readable', 'unreadable'];

const MAX_TEXT = 2000;
const MAX_OTHER_TEXT = 1000;
const MAX_DIFFERENCES = 20;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// ---------- Gemini response schemas ----------

const comparisonResponseSchema = {
  type: 'OBJECT',
  properties: {
    suggestion: { type: 'STRING', enum: SUGGESTIONS },
    confidence: { type: 'STRING', enum: CONFIDENCES },
    differences: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          field: { type: 'STRING' },
          application: { type: 'STRING' },
          document: { type: 'STRING' },
          explanation: { type: 'STRING' },
        },
        required: ['field', 'application', 'document', 'explanation'],
        propertyOrdering: ['field', 'application', 'document', 'explanation'],
      },
    },
    document_category: { type: 'STRING', enum: DOCUMENT_CATEGORIES },
    needs_staff_review: { type: 'BOOLEAN' },
    customer_message_draft: { type: 'STRING' },
  },
  required: ['suggestion', 'confidence', 'differences', 'document_category', 'needs_staff_review', 'customer_message_draft'],
  propertyOrdering: ['suggestion', 'confidence', 'differences', 'document_category', 'needs_staff_review', 'customer_message_draft'],
};

const nullableString = { type: 'STRING', nullable: true };

const extractionResponseSchema = {
  type: 'OBJECT',
  properties: {
    doc_type: { type: 'STRING', enum: DOC_TYPES, nullable: true },
    name: nullableString,
    dob: { ...nullableString, description: 'YYYY-MM-DD or null' },
    address: nullableString,
    date: { ...nullableString, description: 'Document/bill date, YYYY-MM-DD or null' },
    id_number: { ...nullableString, description: 'Aadhaar must be masked as XXXX-XXXX-1234' },
    other_text: { type: 'STRING' },
    readability: { type: 'STRING', enum: READABILITY },
    confidence: { type: 'STRING', enum: CONFIDENCES },
  },
  required: ['doc_type', 'name', 'dob', 'address', 'date', 'id_number', 'other_text', 'readability', 'confidence'],
  propertyOrdering: ['doc_type', 'name', 'dob', 'address', 'date', 'id_number', 'other_text', 'readability', 'confidence'],
};

// ---------- helpers ----------

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStr = (v) => typeof v === 'string';

function checkEnum(obj, key, allowed, errors) {
  if (!(key in obj)) errors.push(`${key} is missing`);
  else if (!allowed.includes(obj[key])) errors.push(`${key} must be one of ${allowed.join(', ')}`);
}

function checkString(obj, key, errors, { max = MAX_TEXT, nullable = false } = {}) {
  if (!(key in obj)) errors.push(`${key} is missing`);
  else if (obj[key] === null && nullable) return;
  else if (!isStr(obj[key])) errors.push(`${key} must be a string${nullable ? ' or null' : ''}`);
  else if (obj[key].length > max) errors.push(`${key} is longer than ${max} characters`);
}

function checkMeta(obj, errors) {
  if ('model_name' in obj && !isStr(obj.model_name)) errors.push('model_name must be a string');
  if ('is_mock' in obj && typeof obj.is_mock !== 'boolean') errors.push('is_mock must be a boolean');
  if ('untrusted' in obj && typeof obj.untrusted !== 'boolean') errors.push('untrusted must be a boolean');
}

function checkUnavailable(obj, errors) {
  if (!isStr(obj.reason) || !obj.reason) errors.push('reason must be a non-empty string');
  if ('is_mock' in obj && typeof obj.is_mock !== 'boolean') errors.push('is_mock must be a boolean');
}

// ---------- validators ----------

/** Validates a comparison result (raw model output or a full AIResult). */
function validateAiOutput(obj) {
  const errors = [];
  if (!isObj(obj)) return { valid: false, errors: ['output must be an object'] };

  if ('ai_available' in obj && typeof obj.ai_available !== 'boolean') errors.push('ai_available must be a boolean');
  if (obj.ai_available === false) {
    checkUnavailable(obj, errors);
    return { valid: errors.length === 0, errors };
  }

  checkEnum(obj, 'suggestion', SUGGESTIONS, errors);
  checkEnum(obj, 'confidence', CONFIDENCES, errors);
  checkEnum(obj, 'document_category', DOCUMENT_CATEGORIES, errors);

  if (!('needs_staff_review' in obj)) errors.push('needs_staff_review is missing');
  else if (typeof obj.needs_staff_review !== 'boolean') errors.push('needs_staff_review must be a boolean');

  checkString(obj, 'customer_message_draft', errors);

  if (!('differences' in obj)) errors.push('differences is missing');
  else if (!Array.isArray(obj.differences)) errors.push('differences must be an array');
  else if (obj.differences.length > MAX_DIFFERENCES) errors.push(`differences has more than ${MAX_DIFFERENCES} items`);
  else {
    obj.differences.forEach((d, i) => {
      if (!isObj(d)) {
        errors.push(`differences[${i}] must be an object`);
        return;
      }
      const sub = [];
      for (const k of ['field', 'application', 'document', 'explanation']) checkString(d, k, sub);
      sub.forEach((e) => errors.push(`differences[${i}].${e}`));
    });
  }

  checkMeta(obj, errors);
  return { valid: errors.length === 0, errors };
}

/** Validates an extraction result (raw model output or a full ExtractionResult). */
function validateExtraction(obj) {
  const errors = [];
  if (!isObj(obj)) return { valid: false, errors: ['output must be an object'] };

  if ('ai_available' in obj && typeof obj.ai_available !== 'boolean') errors.push('ai_available must be a boolean');
  if (obj.ai_available === false) {
    checkUnavailable(obj, errors);
    return { valid: errors.length === 0, errors };
  }

  if (!('doc_type' in obj)) errors.push('doc_type is missing');
  else if (obj.doc_type !== null && !DOC_TYPES.includes(obj.doc_type)) {
    errors.push(`doc_type must be one of ${DOC_TYPES.join(', ')} or null`);
  }
  for (const k of ['name', 'address', 'id_number']) checkString(obj, k, errors, { nullable: true, max: 500 });
  for (const k of ['dob', 'date']) {
    checkString(obj, k, errors, { nullable: true, max: 10 });
    if (isStr(obj[k]) && !DATE_RE.test(obj[k])) errors.push(`${k} must be YYYY-MM-DD or null`);
  }
  checkString(obj, 'other_text', errors, { max: MAX_OTHER_TEXT });
  checkEnum(obj, 'readability', READABILITY, errors);
  checkEnum(obj, 'confidence', CONFIDENCES, errors);

  checkMeta(obj, errors);
  return { valid: errors.length === 0, errors };
}

module.exports = {
  comparisonResponseSchema,
  extractionResponseSchema,
  validateAiOutput,
  validateExtraction,
  ID_DOC_TYPES,
  ADDRESS_PROOF_TYPES,
  ACCEPTED_ADDRESS_PROOF_TYPES,
  DOC_TYPES,
  COMPARED_RECORD_TYPES,
  SUGGESTIONS,
  CONFIDENCES,
  DOCUMENT_CATEGORIES,
  READABILITY,
  MAX_OTHER_TEXT,
};
