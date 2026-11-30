'use strict';

// Names from docs/build-contract.md. Do not rename without team agreement.

const STATUSES = ['AUTO_PASSED', 'NEEDS_REVIEW', 'INFO_REQUESTED', 'APPROVED', 'REJECTED', 'REACTIVATION_OFFERED'];

const DECISION_STATUS = {
  APPROVE: 'APPROVED',
  REQUEST_INFO: 'INFO_REQUESTED',
  REJECT: 'REJECTED',
  REACTIVATE: 'REACTIVATION_OFFERED',
};
const DECISIONS = Object.keys(DECISION_STATUS);

const REASON_TAGS = [
  'NAME_MISMATCH',
  'ADDRESS_MISMATCH',
  'ADDRESS_PROOF',
  'POSSIBLE_EXISTING_CUSTOMER',
  'EXISTING_CUSTOMER',
  'RULE_FAILED',
  'SUSPICIOUS_INPUT',
  'AI_UNAVAILABLE',
  'EXTRACTION_CORRECTED',
  'MANUAL_ENTRY',
];

// R5: identity documents accepted for name/DOB comparison (PAN counts in the prototype).
const ID_DOC_TYPES = ['PAN', 'AADHAAR', 'PASSPORT', 'VOTER_ID', 'DRIVING_LICENCE'];

const UTILITY_BILL_TYPES = ['ELECTRICITY_BILL', 'WATER_BILL', 'GAS_BILL', 'TELEPHONE_BILL'];

// All values allowed in address_proof.doc_type.
const ADDRESS_PROOF_TYPES = [
  ...UTILITY_BILL_TYPES,
  'PROPERTY_TAX_RECEIPT',
  'PENSION_ORDER',
  'EMPLOYER_LETTER',
  'RENT_AGREEMENT',
  'OTHER',
];

// R6: address-proof types that are accepted ("deemed OVDs" in the design).
const ACCEPTED_ADDRESS_PROOF_TYPES = [...UTILITY_BILL_TYPES, 'PROPERTY_TAX_RECEIPT', 'PENSION_ORDER', 'EMPLOYER_LETTER'];

// Every doc_type an extraction may return.
const ALL_DOC_TYPES = [...ID_DOC_TYPES, ...ADDRESS_PROOF_TYPES];

const UPLOAD_PURPOSES = ['ID_DOCUMENT', 'ADDRESS_PROOF'];
const COMPARED_WITH = ['DOCUMENT', 'ADDRESS_PROOF', 'EXISTING_CUSTOMER'];

const CUSTOMER_MESSAGES = {
  AUTO_PASSED: 'Your account has been opened (simulated).',
  NEEDS_REVIEW: 'Your application is being reviewed. We will tell you if we need anything else.',
};

module.exports = {
  STATUSES,
  DECISION_STATUS,
  DECISIONS,
  REASON_TAGS,
  ID_DOC_TYPES,
  UTILITY_BILL_TYPES,
  ADDRESS_PROOF_TYPES,
  ACCEPTED_ADDRESS_PROOF_TYPES,
  ALL_DOC_TYPES,
  UPLOAD_PURPOSES,
  COMPARED_WITH,
  CUSTOMER_MESSAGES,
};
