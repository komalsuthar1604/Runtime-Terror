'use strict';

/**
 * Request validation (zod v4). Every object is strict: unknown fields are rejected.
 * R1 (required fields) and R4 (PAN format) are enforced here -> 400 VALIDATION_ERROR.
 */
const { z } = require('zod');
const { validationError } = require('../errors');
const { DATE_RE, isRealDate } = require('./dates');
const { ADDRESS_PROOF_TYPES, DECISIONS, STATUSES, UPLOAD_PURPOSES } = require('../constants');

const LIMITS = { name: 100, address: 300, text: 1000, idNumber: 30 };
const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

const text = (label, max) => z.string().trim().max(max, `${label} must be at most ${max} characters`);
const requiredText = (label, max) => text(label, max).min(1, `${label} is required`);
const optionalText = (label, max) => text(label, max).nullable().optional();

const date = (label) =>
  z
    .string()
    .trim()
    .regex(DATE_RE, `${label} must be a date in YYYY-MM-DD format`)
    .refine(isRealDate, `${label} is not a real calendar date`);

const fileId = z.uuid('file_id must be the id returned by the upload').nullable().optional();

const applicantSchema = z.strictObject({
  name: requiredText('Name', LIMITS.name),
  dob: date('Date of birth'),
  address: requiredText('Address', LIMITS.address),
  pan: z.string().trim().toUpperCase().regex(PAN_RE, 'PAN must look like ABCDE1234F'),
});

// doc_type is checked loosely here; rule R5 decides whether the type is accepted (-> staff review).
const documentSchema = z.strictObject({
  doc_type: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z_]{2,30}$/, 'Document type must be a value like PAN or AADHAAR'),
  name: requiredText('Name on the document', LIMITS.name),
  dob: date('Date of birth on the document').nullable().optional(),
  address: optionalText('Address on the document', LIMITS.address),
  id_number: optionalText('Document number', LIMITS.idNumber),
  file_id: fileId,
});

const addressProofSchema = z.strictObject({
  doc_type: z.enum(ADDRESS_PROOF_TYPES, `Address proof type must be one of: ${ADDRESS_PROOF_TYPES.join(', ')}`),
  name: requiredText('Name on the address proof', LIMITS.name),
  address: requiredText('Address on the address proof', LIMITS.address),
  date: date('Address proof date'),
  text: optionalText('Address proof text', LIMITS.text),
  file_id: fileId,
});

const applicationInputSchema = z.strictObject({
  application: applicantSchema,
  document: documentSchema,
  address_proof: addressProofSchema.nullable().optional().transform((v) => v ?? null),
});

const documentsInputSchema = z
  .strictObject({
    document: documentSchema.optional(),
    address_proof: addressProofSchema.optional(),
  })
  .refine((v) => v.document !== undefined || v.address_proof !== undefined, {
    message: 'Send a document or an address_proof',
  });

const decisionInputSchema = z.strictObject({
  decision: z.enum(DECISIONS, `decision must be one of: ${DECISIONS.join(', ')}`),
  reason: text('Reason', LIMITS.text).optional().default(''),
  customer_message: requiredText('Customer message', LIMITS.text),
});

const uploadPurposeSchema = z.enum(UPLOAD_PURPOSES, `purpose must be one of: ${UPLOAD_PURPOSES.join(', ')}`);

const caseListQuerySchema = z.strictObject({
  status: z.enum(STATUSES, `status must be one of: ${STATUSES.join(', ')}`).optional().default('NEEDS_REVIEW'),
});

const uuidSchema = z.uuid();

/** Turn zod issues into one readable sentence (max 3 problems). */
function formatIssues(issues) {
  return issues
    .slice(0, 3)
    .map((issue) => {
      const where = issue.path.length ? `${issue.path.join('.')}: ` : '';
      if (!issue.path.length && issue.code === 'invalid_type') return 'The request body must be a JSON object';
      if (issue.code === 'unrecognized_keys') return `${where}unknown field(s) ${issue.keys.join(', ')}`;
      if (issue.code === 'invalid_type' && /received undefined/.test(issue.message)) return `${where}is required`;
      if (issue.code === 'invalid_type') return `${where}has the wrong type`;
      return `${where}${issue.message}`;
    })
    .join('; ');
}

/** Parse `data` with `schema`; throw 400 VALIDATION_ERROR with a readable message on failure. */
function parseOrThrow(schema, data) {
  const result = schema.safeParse(data);
  if (!result.success) throw validationError(formatIssues(result.error.issues));
  return result.data;
}

const isUuid = (value) => uuidSchema.safeParse(value).success;

module.exports = {
  LIMITS,
  PAN_RE,
  applicantSchema,
  documentSchema,
  addressProofSchema,
  applicationInputSchema,
  documentsInputSchema,
  decisionInputSchema,
  uploadPurposeSchema,
  caseListQuerySchema,
  parseOrThrow,
  formatIssues,
  isUuid,
};
