'use strict';

/**
 * Shapes of what the AI package returns (docs/build-contract.md Section 8).
 * The backend uses the lenient versions to sanity-check AI output (extra keys are stripped);
 * the strict versions are used by tests so the fake AI cannot drift from the contract.
 */
const { z } = require('zod');
const { ALL_DOC_TYPES } = require('../constants');
const { DATE_RE } = require('./dates');

const nullableString = z.string().nullable();
const nullableDate = z.string().regex(DATE_RE).nullable();
const confidence = z.enum(['high', 'medium', 'low']);

const unavailableShape = {
  ai_available: z.literal(false),
  reason: z.string(),
  is_mock: z.boolean(),
};

const extractionAvailableShape = {
  ai_available: z.literal(true),
  doc_type: z.enum(ALL_DOC_TYPES).nullable(),
  name: nullableString,
  dob: nullableDate,
  address: nullableString,
  date: nullableDate,
  id_number: nullableString,
  other_text: z.string().max(1000),
  readability: z.enum(['clear', 'partly_readable', 'unreadable']),
  confidence,
  model_name: z.string(),
  is_mock: z.boolean(),
};

const differenceShape = {
  field: z.string(),
  application: nullableString,
  document: nullableString,
  explanation: z.string(),
};

const aiResultAvailableShape = {
  ai_available: z.literal(true),
  suggestion: z.enum(['likely_same', 'possibly_same', 'likely_different', 'uncertain']),
  confidence,
  differences: z.array(z.object(differenceShape)),
  document_category: z.enum(['accepted', 'not_accepted', 'not_applicable']),
  needs_staff_review: z.boolean(),
  customer_message_draft: z.string(),
  model_name: z.string(),
  is_mock: z.boolean(),
  untrusted: z.boolean(),
};

const suspiciousShape = {
  suspicious: z.boolean(),
  matches: z.array(z.string()),
};

function build(objectFn) {
  return {
    extractionResult: z.union([objectFn(extractionAvailableShape), objectFn(unavailableShape)]),
    aiResult: z.union([
      objectFn({ ...aiResultAvailableShape, differences: z.array(objectFn(differenceShape)) }),
      objectFn(unavailableShape),
    ]),
    suspiciousResult: objectFn(suspiciousShape),
  };
}

const lenient = build((shape) => z.object(shape));
const strict = build((shape) => z.strictObject(shape));

module.exports = { lenient, strict };
