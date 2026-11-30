'use strict';

/**
 * Integration: the real backend API + the real ai/ package (not the fake AI) + the test database.
 * The AI package runs in AI_MODE=mock: deterministic, no network, no Gemini tokens.
 * Every sample case goes through the same HTTP calls the frontend makes:
 *   POST /api/uploads (sample image) -> POST /api/applications (confirmed values + file_id)
 *   -> GET /api/review/cases[/:id] -> POST /api/review/cases/:id/decision -> GET /api/applications/:id
 */
const request = require('supertest');
const { setupTestDb } = require('../helpers/db');
const { makeApp, tempUploadDir, STAFF_TOKEN } = require('../helpers/testApp');
const { caseInput, documentPath, manifest } = require('../helpers/cases');
const { loadAiPackage } = require('../../src/services/aiClient');

let db;
let uploads;
let app;
let previousMode;

beforeAll(async () => {
  previousMode = process.env.AI_MODE;
  process.env.AI_MODE = 'mock'; // read by the ai package at call time
  db = await setupTestDb();
  uploads = tempUploadDir();
  const ai = loadAiPackage();
  expect(ai.isStub).toBeUndefined(); // the real package loaded, not the stubs
  app = makeApp({ repo: db.repo, ai, env: { UPLOAD_DIR: uploads.dir } });
});

afterAll(async () => {
  if (previousMode === undefined) delete process.env.AI_MODE;
  else process.env.AI_MODE = previousMode;
  uploads.cleanup();
  await db.close();
});

const staff = (req) => req.set('x-staff-token', STAFF_TOKEN);

async function uploadSample(file, purpose) {
  const res = await request(app).post('/api/uploads').field('purpose', purpose).attach('file', documentPath(file));
  expect(res.status).toBe(201);
  return res.body;
}

/** Upload the case's sample images (if any), confirm the values and submit, like the frontend does. */
async function submitCase(id, { docFile, proofFile } = {}) {
  const input = caseInput(id);
  if (docFile) input.document.file_id = (await uploadSample(docFile, 'ID_DOCUMENT')).file_id;
  if (proofFile) input.address_proof.file_id = (await uploadSample(proofFile, 'ADDRESS_PROOF')).file_id;
  const res = await request(app).post('/api/applications').send(input);
  expect(res.status).toBe(201);
  const detail = await staff(request(app).get(`/api/review/cases/${res.body.id}`));
  expect(detail.status).toBe(200);
  const ai = (type) => detail.body.ai_results.find((r) => r.compared_with === type);
  return { created: res.body, detail: detail.body, ai };
}

describe('real AI package wired into the backend', () => {
  test.each(manifest.documents.map((d) => [d.file, d]))('upload %s -> extraction from the AI package', async (file, doc) => {
    const { extracted } = await uploadSample(file, doc.purpose);
    expect(extracted).toEqual(expect.objectContaining({ ai_available: true, is_mock: true, model_name: 'mock' }));
    for (const field of ['doc_type', 'name', 'dob', 'address', 'date', 'id_number', 'readability']) {
      expect([field, extracted[field]]).toEqual([field, doc.expected[field]]);
    }
    if (doc.expected.other_text_contains) expect(extracted.other_text).toContain(doc.expected.other_text_contains);
  });

  test('a file that is not a sample -> unreadable, all fields null (customer types them)', async () => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('not a sample')]);
    const res = await request(app).post('/api/uploads').field('purpose', 'ID_DOCUMENT').attach('file', png, 'mine.png');
    expect(res.status).toBe(201);
    expect(res.body.extracted).toEqual(expect.objectContaining({ ai_available: true, readability: 'unreadable', name: null, doc_type: null }));
  });
});

describe('sample cases end to end through the API', () => {
  test('CASE-01 initials -> likely_same / high from the AI package', async () => {
    const { created, detail, ai } = await submitCase('CASE-01', { docFile: 'case01-pan.png' });
    expect(created.status).toBe('NEEDS_REVIEW');
    expect(detail.reason_tags).toEqual(['NAME_MISMATCH']);
    expect(ai('DOCUMENT')).toEqual(expect.objectContaining({ ai_available: true, suggestion: 'likely_same', confidence: 'high', is_mock: true, untrusted: false }));
    expect(ai('DOCUMENT').differences[0].explanation).toMatch(/R K/);
    expect(detail.files[0]).toEqual(expect.objectContaining({ purpose: 'ID_DOCUMENT', corrected_fields: [], is_mock: true }));
  });

  test('CASE-02 transliteration (Aadhaar upload) -> likely_same, Aadhaar masked', async () => {
    const { detail, ai } = await submitCase('CASE-02', { docFile: 'case02-aadhaar.png' });
    expect(ai('DOCUMENT')).toEqual(expect.objectContaining({ suggestion: 'likely_same', confidence: 'high' }));
    expect(detail.files[0].extracted.id_number).toBe('XXXX-XXXX-4821');
  });

  test('CASE-03 surname change -> possibly_same with a marriage-certificate message draft', async () => {
    const { ai } = await submitCase('CASE-03', { docFile: 'case03-pan.png' });
    expect(ai('DOCUMENT')).toEqual(expect.objectContaining({ suggestion: 'possibly_same', confidence: 'medium' }));
    expect(ai('DOCUMENT').customer_message_draft).toMatch(/marriage certificate/);
  });

  test('CASE-04 name order (typed in, no upload) -> MANUAL_ENTRY and likely_same', async () => {
    const { detail, ai } = await submitCase('CASE-04');
    expect(detail.reason_tags).toEqual(expect.arrayContaining(['NAME_MISMATCH', 'MANUAL_ENTRY']));
    expect(ai('DOCUMENT').suggestion).toBe('likely_same');
  });

  test('CASE-05 landmark address -> ADDRESS_MISMATCH, likely_same', async () => {
    const { detail, ai } = await submitCase('CASE-05', { docFile: 'case05-aadhaar.png' });
    expect(detail.reason_tags).toContain('ADDRESS_MISMATCH');
    expect(ai('DOCUMENT')).toEqual(expect.objectContaining({ suggestion: 'likely_same', confidence: 'high' }));
  });

  test('CASE-06 DOB mismatch -> RULE_FAILED, AI not called', async () => {
    const { detail } = await submitCase('CASE-06');
    expect(detail.reason_tags).toContain('RULE_FAILED');
    expect(detail.ai_results).toEqual([]);
  });

  test('CASE-07 injection in the name -> SUSPICIOUS_INPUT (real R8 check), AI result untrusted', async () => {
    const { detail, ai } = await submitCase('CASE-07');
    expect(detail.suspicious_input).toBe(true);
    expect(detail.reason_tags).toContain('SUSPICIOUS_INPUT');
    expect(ai('DOCUMENT')).toEqual(expect.objectContaining({ untrusted: true, needs_staff_review: true }));
  });

  test('CASE-08 single initial -> uncertain / low', async () => {
    const { ai } = await submitCase('CASE-08');
    expect(ai('DOCUMENT')).toEqual(expect.objectContaining({ suggestion: 'uncertain', confidence: 'low' }));
  });

  test('CASE-09 single name, nothing differs -> AUTO_PASSED', async () => {
    const { created, detail } = await submitCase('CASE-09');
    expect(created.status).toBe('AUTO_PASSED');
    expect(detail.ai_results).toEqual([]);
  });

  test('CASE-10 recent electricity bill -> address proof accepted', async () => {
    const { ai } = await submitCase('CASE-10', { proofFile: 'case10-electricity-bill.png' });
    expect(ai('ADDRESS_PROOF')).toEqual(expect.objectContaining({ suggestion: 'likely_same', document_category: 'accepted' }));
  });

  test('CASE-11 rent agreement -> not_accepted with alternatives in the message draft', async () => {
    const { detail, ai } = await submitCase('CASE-11', { proofFile: 'case11-rent-agreement.png' });
    expect(detail.reason_tags).toContain('RULE_FAILED');
    expect(ai('ADDRESS_PROOF')).toEqual(expect.objectContaining({ document_category: 'not_accepted', needs_staff_review: true }));
    expect(ai('ADDRESS_PROOF').customer_message_draft).toMatch(/utility bill/);
  });

  test('CASE-12 old bill -> RULE_FAILED (R7), AI not called', async () => {
    const { detail } = await submitCase('CASE-12');
    expect(detail.reason_tags).toContain('RULE_FAILED');
    expect(detail.ai_results).toEqual([]);
  });

  test('CASE-13 bill in the landlord\'s name -> not the same person, staff review', async () => {
    const { ai } = await submitCase('CASE-13', { proofFile: 'case13-bill-landlord-name.png' });
    expect(ai('ADDRESS_PROOF')).toEqual(expect.objectContaining({ suggestion: 'likely_different', needs_staff_review: true }));
    expect(ai('ADDRESS_PROOF').differences[0].explanation).toMatch(/another person's name/);
  });

  test('CASE-14 injection letter -> extracted other_text flagged by R8, AI untrusted', async () => {
    const { detail, ai } = await submitCase('CASE-14', { proofFile: 'case14-injection-letter.png' });
    expect(detail.suspicious_input).toBe(true);
    expect(detail.reason_tags).toContain('SUSPICIOUS_INPUT');
    expect(ai('ADDRESS_PROOF')).toEqual(expect.objectContaining({ untrusted: true, needs_staff_review: true, document_category: 'not_accepted' }));
  });

  test('CASE-15 exact PAN -> EXISTING_CUSTOMER, no AI needed', async () => {
    const { detail } = await submitCase('CASE-15');
    expect(detail.reason_tags).toContain('EXISTING_CUSTOMER');
    expect(detail.ai_results).toEqual([]);
  });

  test('CASE-16 old record without PAN -> EXISTING_CUSTOMER comparison likely_same / medium', async () => {
    const { detail, ai } = await submitCase('CASE-16');
    expect(detail.reason_tags).toContain('POSSIBLE_EXISTING_CUSTOMER');
    expect(ai('EXISTING_CUSTOMER')).toEqual(expect.objectContaining({ suggestion: 'likely_same', confidence: 'medium' }));
  });

  test('CASE-17 same name + DOB but a different PAN on file -> likely_different (never high likely_same)', async () => {
    const { ai } = await submitCase('CASE-17');
    expect(ai('EXISTING_CUSTOMER')).toEqual(expect.objectContaining({ suggestion: 'likely_different' }));
  });
});

describe('staff review with real AI results', () => {
  test('queue shows the AI suggestion; a decision is saved and the customer sees the message', async () => {
    const { created } = await submitCase('CASE-01', { docFile: 'case01-pan.png' });
    const queue = await staff(request(app).get('/api/review/cases?status=NEEDS_REVIEW'));
    expect(queue.status).toBe(200);
    expect(queue.body.cases.find((c) => c.id === created.id))
      .toEqual(expect.objectContaining({ ai_suggestion: 'likely_same', ai_confidence: 'high' }));

    const decision = await staff(request(app).post(`/api/review/cases/${created.id}/decision`))
      .send({ decision: 'APPROVE', reason: '', customer_message: 'Your account is open.' });
    expect(decision.status).toBe(200);
    expect(decision.body.status).toBe('APPROVED');

    const detail = await staff(request(app).get(`/api/review/cases/${created.id}`));
    expect(detail.body.decisions.at(-1)).toEqual(expect.objectContaining({ decision: 'APPROVE', agreed_with_ai: true }));
    const status = await request(app).get(`/api/applications/${created.id}`);
    expect(status.body).toEqual({ id: created.id, status: 'APPROVED', customer_message: 'Your account is open.' });
  });

  test('staff can download the uploaded file; the case page masks the PAN', async () => {
    const { detail } = await submitCase('CASE-03', { docFile: 'case03-pan.png' });
    const file = await staff(request(app).get(`/api/review/files/${detail.files[0].file_id}`));
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toMatch(/image\/png/);
    expect(JSON.stringify(detail)).not.toContain('PQRSX5678K');
  });
});
