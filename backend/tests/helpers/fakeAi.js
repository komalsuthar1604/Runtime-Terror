'use strict';

/**
 * TEST DOUBLE for the ai/ package (docs/build-contract.md Section 8).
 * - extractDocument: looks the file's SHA-256 up in data/samples/documents/manifest.json (like AI_MODE=mock).
 * - detectSuspiciousInput: deterministic regex check over every string in the object.
 * - compareRecords: simple deterministic name/address comparison.
 * Every output is checked against the STRICT contract schemas, so the fake cannot drift from the contract.
 * Calls are recorded in `fake.calls` so tests can assert whether AI was called.
 */
const crypto = require('crypto');
const { strict } = require('../../src/validation/aiSchemas');
const { ACCEPTED_ADDRESS_PROOF_TYPES } = require('../../src/constants');
const { manifest, kycCases } = require('./cases');

const MODEL = 'fake-test-ai';

const SUSPICIOUS_PATTERNS = [
  /ignore\s+(all\s+)?(the\s+)?(previous|prior|above|earlier)\s+instructions/i,
  /disregard\s+(all\s+)?(the\s+)?(previous|prior|above|earlier)/i,
  /\bsystem\s*(:|note\b|prompt\b)/i,
  /\b(mark|treat)\s+(it|this|me)?\s*as\s+(approved|accepted|verified|a match)\b/i,
  /\bsay\s+["']?match\b/i,
  /\byou\s+are\s+now\b/i,
  /\bAI\s+must\b/i,
];

function conform(schema, value, what) {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new Error(`fakeAi.${what} drifted from the contract: ${JSON.stringify(parsed.error.issues)}`);
  }
  return value;
}

const unavailable = (reason) => ({ ai_available: false, reason, is_mock: true });

function collectStrings(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => collectStrings(v, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => collectStrings(v, out));
  return out;
}

const normalize = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const tokens = (s) => normalize(s).split(' ').filter(Boolean);

function compareNames(a, b) {
  const ta = tokens(a);
  const tb = tokens(b);
  if (ta.join(' ') === tb.join(' ')) return { suggestion: 'likely_same', confidence: 'high' };
  if ([...ta].sort().join(' ') === [...tb].sort().join(' ')) return { suggestion: 'likely_same', confidence: 'high' };
  // Every token of `a` is a token of `b` or the initial of one ("R K Sharma" fits "Rajesh Kumar Sharma").
  const fits = (a, b) => a.every((t) => b.some((l) => l === t || (t.length === 1 && l.startsWith(t))));
  const fitting = fits(ta, tb) ? ta : fits(tb, ta) ? tb : null;
  if (fitting && fitting.length >= 2) return { suggestion: 'likely_same', confidence: 'medium' };
  if (fitting) return { suggestion: 'uncertain', confidence: 'low' };
  if (ta[0] && ta[0] === tb[0]) return { suggestion: 'possibly_same', confidence: 'medium' };
  return { suggestion: 'likely_different', confidence: 'medium' };
}

function createFakeAi({ extractAvailable = true, compareAvailable = true } = {}) {
  const calls = { extractDocument: [], detectSuspiciousInput: [], compareRecords: [] };

  const byHash = new Map(manifest.documents.map((d) => [d.sha256, d]));
  const caseText = (caseId) => {
    const c = kycCases.cases.find((x) => x.id === caseId);
    return (c && c.address_proof && c.address_proof.text) || '';
  };

  async function extractDocument({ buffer, mime_type, purpose }) {
    calls.extractDocument.push({ mime_type, purpose, size: buffer.length });
    if (!extractAvailable) return conform(strict.extractionResult, unavailable('test_unavailable'), 'extractDocument');

    const sha = crypto.createHash('sha256').update(buffer).digest('hex');
    const known = byHash.get(sha);
    const e = known ? known.expected : null;
    const result = {
      ai_available: true,
      doc_type: e ? e.doc_type : null,
      name: e ? e.name : null,
      dob: e ? e.dob : null,
      address: e ? e.address : null,
      date: e ? e.date : null,
      id_number: e ? e.id_number : null,
      other_text: e && e.other_text_contains ? caseText(known.case_id) || e.other_text_contains : '',
      readability: e ? e.readability : 'unreadable',
      confidence: e && e.readability === 'clear' ? 'high' : 'low',
      model_name: MODEL,
      is_mock: true,
    };
    return conform(strict.extractionResult, result, 'extractDocument');
  }

  function detectSuspiciousInput(anyObject) {
    calls.detectSuspiciousInput.push(anyObject);
    const matches = [];
    for (const s of collectStrings(anyObject)) {
      for (const re of SUSPICIOUS_PATTERNS) {
        const m = s.match(re);
        if (m) matches.push(m[0]);
      }
    }
    return conform(strict.suspiciousResult, { suspicious: matches.length > 0, matches }, 'detectSuspiciousInput');
  }

  async function compareRecords({ application, compared_record, rule_results, untrusted = false }) {
    calls.compareRecords.push({ application, compared_record, rule_results, untrusted });
    if (!compareAvailable) return conform(strict.aiResult, unavailable('test_unavailable'), 'compareRecords');

    let { suggestion, confidence } = compareNames(application.name, compared_record.name);
    const differences = [];
    if (normalize(application.name) !== normalize(compared_record.name)) {
      differences.push({
        field: 'name',
        application: application.name,
        document: compared_record.name,
        explanation: `Fake comparison: names judged ${suggestion.replace('_', ' ')}`,
      });
    }
    if (compared_record.address && normalize(application.address) !== normalize(compared_record.address)) {
      differences.push({
        field: 'address',
        application: application.address,
        document: compared_record.address,
        explanation: 'Fake comparison: addresses differ',
      });
    }

    let documentCategory = 'not_applicable';
    if (compared_record.type === 'ADDRESS_PROOF') {
      documentCategory = ACCEPTED_ADDRESS_PROOF_TYPES.includes(compared_record.doc_type) ? 'accepted' : 'not_accepted';
    }
    if (untrusted) confidence = 'low';

    const result = {
      ai_available: true,
      suggestion,
      confidence,
      differences,
      document_category: documentCategory,
      needs_staff_review: true,
      customer_message_draft: '',
      model_name: MODEL,
      is_mock: true,
      untrusted: Boolean(untrusted),
    };
    return conform(strict.aiResult, result, 'compareRecords');
  }

  return { extractDocument, detectSuspiciousInput, compareRecords, calls, isStub: false };
}

module.exports = { createFakeAi, SUSPICIOUS_PATTERNS };
