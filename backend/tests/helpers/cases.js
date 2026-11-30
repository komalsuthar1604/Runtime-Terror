'use strict';

const path = require('path');

const DATA_DIR = path.resolve(__dirname, '../../../data/samples');
const kycCases = require(path.join(DATA_DIR, 'kyc-cases.json'));
const manifest = require(path.join(DATA_DIR, 'documents/manifest.json'));

// Fixed "today" for every test (matches the dates in the sample data).
const FIXED_NOW = new Date('2026-11-30T10:00:00Z');

const clone = (v) => JSON.parse(JSON.stringify(v));

function getCase(id) {
  const found = kycCases.cases.find((c) => c.id === id);
  if (!found) throw new Error(`Unknown case ${id}`);
  return clone(found);
}

/** The application input part of a case (the shape POST /api/applications accepts). */
function caseInput(id) {
  const { application, document, address_proof } = getCase(id);
  return { application, document, address_proof };
}

const documentPath = (file) => path.join(DATA_DIR, 'documents', file);

module.exports = { DATA_DIR, kycCases, manifest, FIXED_NOW, getCase, caseInput, documentPath, clone };
