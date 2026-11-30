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

const ACCEPTED_PROOF = ['ELECTRICITY_BILL', 'WATER_BILL', 'GAS_BILL', 'TELEPHONE_BILL', 'PROPERTY_TAX_RECEIPT', 'PENSION_ORDER', 'EMPLOYER_LETTER'];
const UTILITY_BILLS = ['ELECTRICITY_BILL', 'WATER_BILL', 'GAS_BILL', 'TELEPHONE_BILL'];
const APPLICATION_DATE = '2026-11-30'; // the sample data's "today"

function withinTwoMonths(date) {
  const limit = new Date(`${APPLICATION_DATE}T00:00:00Z`);
  limit.setUTCMonth(limit.getUTCMonth() - 2);
  return date >= limit.toISOString().slice(0, 10);
}

/** rule_results exactly as the backend sends them (docs/build-contract.md §8). */
function ruleResultsFor(c, record) {
  const dob_match = c.application.dob === c.document.dob;
  if (record.type === 'EXISTING_CUSTOMER') {
    return { dob_match: true, pan_match: record.pan ? record.pan === c.application.pan : null };
  }
  if (record.type === 'ADDRESS_PROOF') {
    return {
      dob_match,
      address_proof_type_accepted: ACCEPTED_PROOF.includes(record.doc_type),
      bill_recent_enough: !UTILITY_BILLS.includes(record.doc_type) || withinTwoMonths(record.date),
    };
  }
  return { dob_match };
}

function buildCompareInput(c, data = loadCases()) {
  const untrusted = detectSuspiciousInput({
    application: c.application,
    document: c.document,
    address_proof: c.address_proof,
  }).suspicious;
  const compared_record = comparedRecordFor(c, data);
  return {
    application: { ...c.application },
    compared_record,
    rule_results: ruleResultsFor(c, compared_record),
    untrusted,
  };
}

module.exports = { buildCompareInput, loadCases, CASES_PATH };
