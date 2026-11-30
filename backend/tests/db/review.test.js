'use strict';

const request = require('supertest');
const { setupTestDb } = require('../helpers/db');
const { makeApp, tempUploadDir, STAFF_TOKEN } = require('../helpers/testApp');
const { createStubAi } = require('../../src/services/aiClient');
const { createFakeAi } = require('../helpers/fakeAi');
const { CUSTOMER_MESSAGES } = require('../../src/constants');
const { caseInput, documentPath } = require('../helpers/cases');

let db;
let uploads;
let app;
beforeAll(async () => {
  db = await setupTestDb();
  uploads = tempUploadDir();
  app = makeApp({ repo: db.repo, env: { UPLOAD_DIR: uploads.dir } });
});
afterAll(async () => {
  uploads.cleanup();
  await db.close();
});

const staff = (req) => req.set('x-staff-token', STAFF_TOKEN);
const submit = async (input, target = app) => {
  const res = await request(target).post('/api/applications').send(input);
  expect(res.status).toBe(201);
  return res.body;
};
const detail = async (id) => {
  const res = await staff(request(app).get(`/api/review/cases/${id}`));
  expect(res.status).toBe(200);
  return res.body;
};
const decide = (id, body) => staff(request(app).post(`/api/review/cases/${id}/decision`)).send(body);

describe('GET /api/review/cases', () => {
  test('default queue = NEEDS_REVIEW cases as CaseSummary, with the latest AI suggestion', async () => {
    const reviewCase = await submit(caseInput('CASE-01'));
    const autoPassed = await submit(caseInput('CASE-09')); // single name, all matching -> AUTO_PASSED
    expect(autoPassed.status).toBe('AUTO_PASSED');

    const res = await staff(request(app).get('/api/review/cases'));
    expect(res.status).toBe(200);
    expect(Object.keys(res.body)).toEqual(['cases']);
    const summary = res.body.cases.find((c) => c.id === reviewCase.id);
    expect(summary).toEqual({
      id: reviewCase.id,
      name: 'Rajesh Kumar Sharma',
      status: 'NEEDS_REVIEW',
      reason_tags: ['NAME_MISMATCH', 'MANUAL_ENTRY'],
      ai_suggestion: 'likely_same',
      ai_confidence: 'medium',
      created_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
    });
    expect(res.body.cases.every((c) => c.status === 'NEEDS_REVIEW')).toBe(true);
    expect(res.body.cases.some((c) => c.id === autoPassed.id)).toBe(false);
  });

  test('filter by status', async () => {
    const autoPassed = await submit(caseInput('CASE-09'));
    const res = await staff(request(app).get('/api/review/cases?status=AUTO_PASSED'));
    expect(res.status).toBe(200);
    expect(res.body.cases.map((c) => c.id)).toContain(autoPassed.id);
    expect(res.body.cases.every((c) => c.status === 'AUTO_PASSED')).toBe(true);
  });

  test('a case without an AI result has null ai_suggestion / ai_confidence', async () => {
    const ruleFailed = await submit(caseInput('CASE-06'));
    const res = await staff(request(app).get('/api/review/cases'));
    expect(res.body.cases.find((c) => c.id === ruleFailed.id)).toEqual(
      expect.objectContaining({ ai_suggestion: null, ai_confidence: null, reason_tags: ['RULE_FAILED', 'MANUAL_ENTRY'] })
    );
  });

  test('unknown status or extra query params -> 400', async () => {
    expect((await staff(request(app).get('/api/review/cases?status=DONE'))).status).toBe(400);
    expect((await staff(request(app).get('/api/review/cases?limit=5'))).status).toBe(400);
  });
});

describe('GET /api/review/cases/:id', () => {
  test('CASE-01 with upload: masked PAN, files[] without storage paths, AI results, rules, tags', async () => {
    const up = await request(app).post('/api/uploads').field('purpose', 'ID_DOCUMENT').attach('file', documentPath('case01-pan.png'));
    const input = caseInput('CASE-01');
    input.document.file_id = up.body.file_id;
    input.document.name = 'R. K. Sharma'; // changed from the extracted "R K Sharma"
    const created = await submit(input);
    const body = await detail(created.id);

    expect(Object.keys(body).sort()).toEqual(
      [
        'id', 'status', 'created_at', 'application', 'document', 'address_proof', 'rule_results', 'suspicious_input',
        'reason_tags', 'matched_customer', 'files', 'ai_results', 'decisions',
      ].sort()
    );
    expect(body.application).toEqual({
      name: 'Rajesh Kumar Sharma',
      dob: '1990-04-15',
      address: 'Flat 3B, Green Park Apartments, Pune 411001',
      pan: 'XXXXX1234F',
    });
    expect(body.document).toEqual({ doc_type: 'PAN', name: 'R. K. Sharma', dob: '1990-04-15', address: '', id_number: 'XXXXX1234F' });
    expect(body.address_proof).toBeNull();
    expect(body.rule_results.map((r) => r.id)).toEqual(['R2', 'R3', 'R5', 'R6', 'R7', 'R8']);
    expect(body.reason_tags).toEqual(['NAME_MISMATCH', 'EXTRACTION_CORRECTED']);
    expect(body.matched_customer).toBeNull();
    expect(body.files).toEqual([
      {
        file_id: up.body.file_id,
        purpose: 'ID_DOCUMENT',
        original_name: 'case01-pan.png',
        mime_type: 'image/png',
        extracted: expect.objectContaining({ doc_type: 'PAN', name: 'R K Sharma', id_number: 'XXXXX1234F' }),
        corrected_fields: ['name'],
        is_mock: true,
      },
    ]);
    expect(body.ai_results).toEqual([
      expect.objectContaining({ ai_available: true, compared_with: 'DOCUMENT', suggestion: expect.any(String), untrusted: false }),
    ]);
    expect(body.ai_results[0]).not.toHaveProperty('id');
    expect(body.decisions).toEqual([]);

    // No full ID numbers and no storage paths anywhere in the response.
    const raw = JSON.stringify(body);
    expect(raw).not.toMatch(/ABCDE1234F/);
    expect(raw).not.toMatch(/storage_path|uploads[\\/]/);
  });

  test('CASE-15: matched customer with masked PAN and masked accounts', async () => {
    const created = await submit(caseInput('CASE-15'));
    const body = await detail(created.id);
    expect(body.matched_customer).toEqual({
      customer_id: 'CUST-0001',
      name: 'Vikram Malhotra',
      dob: '1985-06-11',
      address: '9, Model Town, Delhi 110009',
      pan_masked: 'XXXXX1111A',
      accounts: [
        { account_masked: 'XXXXXX4821', type: 'SAVINGS', opened: '2020-02-14', last_customer_transaction: '2023-08-30', status: 'INOPERATIVE' },
      ],
    });
    expect(body.application.pan).toBe('XXXXX1111A');
    expect(JSON.stringify(body)).not.toMatch(/VWXYZ1111A/);
  });

  test('CASE-16: matched customer without PAN -> pan_masked null', async () => {
    const body = await detail((await submit(caseInput('CASE-16'))).id);
    expect(body.matched_customer).toEqual(expect.objectContaining({ customer_id: 'CUST-0002', name: 'S. Devi', pan_masked: null }));
    expect(body.ai_results[0].compared_with).toBe('EXISTING_CUSTOMER');
  });

  test('CASE-10: address proof shown; Aadhaar stays masked', async () => {
    const body = await detail((await submit(caseInput('CASE-10'))).id);
    expect(body.address_proof).toEqual(expect.objectContaining({ doc_type: 'ELECTRICITY_BILL', date: '2026-11-05' }));
    expect(body.document.id_number).toBe('XXXX-XXXX-6643');
  });

  test('unknown or malformed id -> 404 NOT_FOUND', async () => {
    for (const id of ['00000000-0000-4000-8000-000000000000', 'abc']) {
      const res = await staff(request(app).get(`/api/review/cases/${id}`));
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    }
  });
});

describe('POST /api/review/cases/:id/decision', () => {
  test('APPROVE -> APPROVED; customer sees the staff message; decision saved with agreed_with_ai', async () => {
    const created = await submit(caseInput('CASE-01')); // fake AI: likely_same
    const res = await decide(created.id, { decision: 'APPROVE', reason: '', customer_message: 'Welcome! Your account is open.' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: created.id, status: 'APPROVED' });

    const status = await request(app).get(`/api/applications/${created.id}`);
    expect(status.body).toEqual({ id: created.id, status: 'APPROVED', customer_message: 'Welcome! Your account is open.' });

    const body = await detail(created.id);
    expect(body.decisions).toEqual([{ decision: 'APPROVE', reason: '', agreed_with_ai: true, created_at: expect.any(String) }]);
  });

  test('a decided case cannot be decided again', async () => {
    const created = await submit(caseInput('CASE-01'));
    expect((await decide(created.id, { decision: 'APPROVE', customer_message: 'ok' })).status).toBe(200);
    const again = await decide(created.id, { decision: 'REJECT', reason: 'x', customer_message: 'no' });
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('decisions that agree with the AI need no reason', async () => {
    const created = await submit(caseInput('CASE-17')); // fake AI: likely_same for "Anil Kumar"
    const approve = await decide(created.id, { decision: 'APPROVE', customer_message: 'ok' });
    expect(approve.status).toBe(200);
    expect((await detail(created.id)).decisions[0].agreed_with_ai).toBe(true);
  });

  test('needs_staff_review is ignored: REJECT against likely_same disagrees and needs a reason', async () => {
    const created = await submit(caseInput('CASE-16')); // fake AI: likely_same, needs_staff_review true
    const noReason = await decide(created.id, { decision: 'REJECT', customer_message: 'Please visit a branch.' });
    expect(noReason.status).toBe(400);
    expect(noReason.body.error).toEqual({ code: 'VALIDATION_ERROR', message: expect.stringMatching(/reason/) });

    const ok = await decide(created.id, { decision: 'REJECT', reason: 'Old record address does not match', customer_message: 'Please visit a branch.' });
    expect(ok.status).toBe(200);
    expect((await detail(created.id)).decisions[0].agreed_with_ai).toBe(false);
  });

  test('REQUEST_INFO agrees only with uncertain', async () => {
    const base = createFakeAi();
    const uncertainAi = {
      ...base,
      compareRecords: async (req) => ({ ...(await base.compareRecords(req)), suggestion: 'uncertain', confidence: 'low' }),
    };
    const uncertainApp = makeApp({ repo: db.repo, ai: uncertainAi, env: { UPLOAD_DIR: uploads.dir } });
    const uncertain = await submit(caseInput('CASE-08'), uncertainApp); // "S. Patel" vs "Suresh Patel"
    expect((await decide(uncertain.id, { decision: 'REQUEST_INFO', customer_message: 'Please upload another ID.' })).status).toBe(200);
    expect((await detail(uncertain.id)).decisions[0].agreed_with_ai).toBe(true);

    const likelySame = await submit(caseInput('CASE-01')); // fake AI: likely_same
    expect((await decide(likelySame.id, { decision: 'REQUEST_INFO', customer_message: 'x' })).status).toBe(400);
  });

  test('REJECT agrees with likely_different', async () => {
    const input = caseInput('CASE-03');
    input.document.name = 'Kiran Agarwal'; // fake AI: likely_different
    const created = await submit(input);
    expect((await decide(created.id, { decision: 'REJECT', customer_message: 'Details do not match.' })).status).toBe(200);
    expect((await detail(created.id)).decisions[0].agreed_with_ai).toBe(true);
  });

  test('APPROVE against a likely_different AI suggestion needs a reason and records agreed_with_ai false', async () => {
    const input = caseInput('CASE-03'); // Priya Mehta vs Priya Agarwal -> fake AI: possibly_same
    input.document.name = 'Kiran Agarwal'; // completely different -> likely_different
    const created = await submit(input);
    const noReason = await decide(created.id, { decision: 'APPROVE', customer_message: 'ok' });
    expect(noReason.status).toBe(400);
    expect(noReason.body.error.message).toMatch(/reason/);

    const ok = await decide(created.id, { decision: 'APPROVE', reason: 'Checked the marriage certificate in branch', customer_message: 'Opened.' });
    expect(ok.status).toBe(200);
    expect((await detail(created.id)).decisions[0].agreed_with_ai).toBe(false);
  });

  test('REACTIVATE (CASE-15, no AI result) -> REACTIVATION_OFFERED, agreed_with_ai null', async () => {
    const created = await submit(caseInput('CASE-15'));
    const msg = 'You already have a savings account with us (ending 4821). You can reactivate it by updating your KYC.';
    const res = await decide(created.id, { decision: 'REACTIVATE', customer_message: msg });
    expect(res.body).toEqual({ id: created.id, status: 'REACTIVATION_OFFERED' });
    expect((await request(app).get(`/api/applications/${created.id}`)).body.customer_message).toBe(msg);
    expect((await detail(created.id)).decisions[0].agreed_with_ai).toBeNull();
  });

  test('REQUEST_INFO -> INFO_REQUESTED -> customer resubmits -> NEEDS_REVIEW again', async () => {
    const created = await submit(caseInput('CASE-12')); // old bill
    const askMsg = 'Your electricity bill is more than two months old. Please upload a bill from the last two months.';
    const asked = await decide(created.id, { decision: 'REQUEST_INFO', reason: 'Old bill', customer_message: askMsg });
    expect(asked.body.status).toBe('INFO_REQUESTED');
    expect((await request(app).get(`/api/applications/${created.id}`)).body).toEqual({
      id: created.id,
      status: 'INFO_REQUESTED',
      customer_message: askMsg,
    });

    const newBill = { ...caseInput('CASE-12').address_proof, date: '2026-11-20' };
    const resubmitted = await request(app).post(`/api/applications/${created.id}/documents`).send({ address_proof: newBill });
    expect(resubmitted.status).toBe(200);
    expect(resubmitted.body).toEqual({ id: created.id, status: 'NEEDS_REVIEW' });

    const body = await detail(created.id);
    expect(body.rule_results.find((r) => r.id === 'R7').result).toBe('pass');
    expect(body.reason_tags).not.toContain('RULE_FAILED');
    expect(body.address_proof.date).toBe('2026-11-20');
    expect(body.ai_results.map((r) => r.compared_with)).toEqual(['DOCUMENT', 'ADDRESS_PROOF']);
    expect((await request(app).get(`/api/applications/${created.id}`)).body.customer_message).toBe(CUSTOMER_MESSAGES.NEEDS_REVIEW);
  });

  test('invalid bodies -> 400; unknown case -> 404', async () => {
    const created = await submit(caseInput('CASE-01'));
    expect((await decide(created.id, { decision: 'MAYBE', customer_message: 'x' })).status).toBe(400);
    expect((await decide(created.id, { decision: 'APPROVE' })).status).toBe(400);
    expect((await decide(created.id, { decision: 'APPROVE', customer_message: 'x', status: 'APPROVED' })).status).toBe(400);
    const missing = await decide('00000000-0000-4000-8000-000000000000', { decision: 'APPROVE', customer_message: 'x' });
    expect(missing.status).toBe(404);
  });

  test('AI unavailable case: decision allowed without a reason (no AI to disagree with)', async () => {
    const stubbed = makeApp({ repo: db.repo, ai: createStubAi(), env: { UPLOAD_DIR: uploads.dir } });
    const created = await submit(caseInput('CASE-01'), stubbed);
    const body = await detail(created.id);
    expect(body.reason_tags).toContain('AI_UNAVAILABLE');
    expect(body.ai_results).toEqual([{ ai_available: false, reason: 'ai_package_missing', is_mock: false, compared_with: 'DOCUMENT' }]);
    const res = await decide(created.id, { decision: 'REJECT', customer_message: 'Please visit a branch.' });
    expect(res.status).toBe(200);
    expect((await detail(created.id)).decisions[0].agreed_with_ai).toBeNull();
  });
});
