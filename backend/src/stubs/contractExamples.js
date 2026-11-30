'use strict';

/**
 * MILESTONE 1 ONLY — hard-coded, contract-shaped responses so the frontend can integrate early.
 * Shapes follow docs/build-contract.md Sections 5–8. Removed once real logic lands.
 */
const crypto = require('crypto');

const CASE_ID = '3f1c2b6e-8a4d-4e0f-9b1a-2c3d4e5f6a7b';
const FILE_ID = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const CREATED_AT = '2026-11-30T10:15:00Z';

const MESSAGES = {
  AUTO_PASSED: 'Your account has been opened (simulated).',
  NEEDS_REVIEW: 'Your application is being reviewed. We will tell you if we need anything else.',
};

const extraction = (purpose) =>
  purpose === 'ADDRESS_PROOF'
    ? {
        ai_available: true,
        doc_type: 'ELECTRICITY_BILL',
        name: 'Arjun Nair',
        dob: null,
        address: 'Flat 204, Sunrise Residency, Whitefield, Bengaluru 560066',
        date: '2026-11-05',
        id_number: null,
        other_text: '',
        readability: 'clear',
        confidence: 'high',
        model_name: 'stub',
        is_mock: true,
      }
    : {
        ai_available: true,
        doc_type: 'PAN',
        name: 'R K Sharma',
        dob: '1990-04-15',
        address: null,
        date: null,
        id_number: 'ABCDE1234F',
        other_text: '',
        readability: 'clear',
        confidence: 'high',
        model_name: 'stub',
        is_mock: true,
      };

const caseSummary = {
  id: CASE_ID,
  name: 'Rajesh Kumar Sharma',
  status: 'NEEDS_REVIEW',
  reason_tags: ['NAME_MISMATCH'],
  ai_suggestion: 'likely_same',
  ai_confidence: 'high',
  created_at: CREATED_AT,
};

const caseDetail = {
  id: CASE_ID,
  status: 'NEEDS_REVIEW',
  created_at: CREATED_AT,
  application: {
    name: 'Rajesh Kumar Sharma',
    dob: '1990-04-15',
    address: 'Flat 3B, Green Park Apartments, Pune 411001',
    pan: 'XXXXX1234F',
  },
  document: {
    doc_type: 'PAN',
    name: 'R K Sharma',
    dob: '1990-04-15',
    address: '',
    id_number: 'XXXXX1234F',
  },
  address_proof: null,
  rule_results: [
    { id: 'R2', name: 'Minimum age', result: 'pass', detail: 'Applicant is 36 years old' },
    { id: 'R3', name: 'DOB match', result: 'pass', detail: 'DOB matches the document' },
    { id: 'R5', name: 'ID document type', result: 'pass', detail: 'PAN is an accepted identity document' },
    { id: 'R6', name: 'Address proof type', result: 'skip', detail: 'No address proof given' },
    { id: 'R7', name: 'Utility bill age', result: 'skip', detail: 'No utility bill given' },
    { id: 'R8', name: 'Suspicious input', result: 'pass', detail: 'No instruction-like text found' },
  ],
  suspicious_input: false,
  reason_tags: ['NAME_MISMATCH'],
  matched_customer: null,
  files: [
    {
      file_id: FILE_ID,
      purpose: 'ID_DOCUMENT',
      original_name: 'pan.png',
      mime_type: 'image/png',
      extracted: { ...extraction('ID_DOCUMENT'), id_number: 'XXXXX1234F' },
      corrected_fields: [],
      is_mock: true,
    },
  ],
  ai_results: [
    {
      ai_available: true,
      suggestion: 'likely_same',
      confidence: 'high',
      differences: [
        {
          field: 'name',
          application: 'Rajesh Kumar Sharma',
          document: 'R K Sharma',
          explanation: "'R K' matches the initials of 'Rajesh Kumar'",
        },
      ],
      document_category: 'not_applicable',
      needs_staff_review: true,
      customer_message_draft: '',
      model_name: 'stub',
      is_mock: true,
      untrusted: false,
      compared_with: 'DOCUMENT',
    },
  ],
  decisions: [],
};

const newId = () => crypto.randomUUID();

module.exports = { CASE_ID, FILE_ID, MESSAGES, extraction, caseSummary, caseDetail, newId };
