'use strict';

/**
 * Builds the compareRecords() input the backend would send for a sample case
 * from data/samples/kyc-cases.json. Shared by tests and eval.
 * Deliberately passes full application/document objects (incl. pan / id_number)
 * so tests can prove the package strips them.
 */

const path = require('path');
const { detectSuspiciousInput } = require('../src/suspicious');

const CASES_PATH = path.join(__dirname, '..', '..', 'data', 'samples', 'kyc-cases.json');

function loadCases() {
  return require(CASES_PATH);
}

function comparedRecordFor(c, data) {
  if (c.address_proof) return { type: 'ADDRESS_PROOF', ...c.address_proof };
  const lookup = c.expected_db_lookup;
  if (lookup && lookup.customer_id && lookup.method !== 'exact_pan') {
    const cust = data.existing_customers.find((x) => x.customer_id === lookup.customer_id);
    if (cust) {
      return { type: 'EXISTING_CUSTOMER', doc_type: null, name: cust.name, address: cust.address, date: null, pan: cust.pan };
    }
  }
  return { type: 'DOCUMENT', ...c.document };
}

function buildCompareInput(c, data = loadCases()) {
  const untrusted = detectSuspiciousInput({
    application: c.application,
    document: c.document,
    address_proof: c.address_proof,
  }).suspicious;
  return {
    application: { ...c.application },
    compared_record: comparedRecordFor(c, data),
    rule_results: { dob_match: c.application.dob === c.document.dob },
    untrusted,
  };
}

module.exports = { buildCompareInput, loadCases, CASES_PATH };
