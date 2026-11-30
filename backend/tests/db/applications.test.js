'use strict';

const request = require('supertest');
const { setupTestDb } = require('../helpers/db');
const { makeApp, tempUploadDir } = require('../helpers/testApp');
const { createFakeAi } = require('../helpers/fakeAi');
const { createStubAi } = require('../../src/services/aiClient');
const { CUSTOMER_MESSAGES } = require('../../src/constants');
const { caseInput, documentPath } = require('../helpers/cases');

let db;
let uploads;
let fake;
let app;
beforeAll(async () => {
  db = await setupTestDb();
  uploads = tempUploadDir();
});
beforeEach(() => {
  fake = createFakeAi();
  app = makeApp({ repo: db.repo, ai: fake, env: { UPLOAD_DIR: uploads.dir } });
});
afterAll(async () => {
  uploads.cleanup();
  await db.close();
});

const submit = (input, target = app) => request(target).post('/api/applications').send(input);
const uploadFile = async (file, purpose, target = app) => {
  const res = await request(target).post('/api/uploads').field('purpose', purpose).attach('file', documentPath(file));
  expect(res.status).toBe(201);
  return res.body;
};
/** Submit and return the stored application, its AI results and linked uploads. */
async function submitAndLoad(input, target = app) {
  const res = await submit(input, target);
  expect(res.status).toBe(201);
  const stored = await db.repo.getApplication(res.body.id);
  const aiResults = await db.repo.listAiResults(res.body.id);
  const files = await db.repo.listUploadsForApplication(res.body.id);
  return { res, stored, aiResults, files };
}
const rule = (stored, id) => stored.rule_results.find((r) => r.id === id);

function cleanInput() {
  return {
    application: { name: 'Meera Pillai', dob: '1996-05-05', address: '7, Lake View Road, Kochi 682001', pan: 'MEERA1234P' },
    document: { doc_type: 'PAN', name: 'Meera Pillai', dob: '1996-05-05', id_number: 'MEERA1234P' },
    address_proof: null,
  };
}

describe('POST /api/applications', () => {
  test('clean application -> 201 AUTO_PASSED with the contract message; AI comparison not called', async () => {
    const { res, stored, aiResults } = await submitAndLoad(cleanInput());
    expect(res.body).toEqual({ id: expect.any(String), status: 'AUTO_PASSED', customer_message: CUSTOMER_MESSAGES.AUTO_PASSED });
    expect(stored.reason_tags).toEqual(['MANUAL_ENTRY']);
    expect(stored.rule_results.map((r) => r.result)).toEqual(['pass', 'pass', 'pass', 'skip', 'skip', 'pass']);
    expect(aiResults).toEqual([]);
    expect(fake.calls.compareRecords).toHaveLength(0);
  });

  test('CASE-01 with the uploaded PAN -> NEEDS_REVIEW, NAME_MISMATCH and a DOCUMENT ai_result', async () => {
    const file = await uploadFile('case01-pan.png', 'ID_DOCUMENT');
    const input = caseInput('CASE-01');
    input.document.file_id = file.file_id;
    const { res, stored, aiResults, files } = await submitAndLoad(input);

    expect(res.body).toEqual({ id: expect.any(String), status: 'NEEDS_REVIEW', customer_message: CUSTOMER_MESSAGES.NEEDS_REVIEW });
    expect(stored.reason_tags).toEqual(['NAME_MISMATCH']);
    expect(aiResults).toHaveLength(1);
    expect(aiResults[0]).toEqual(expect.objectContaining({ compared_with: 'DOCUMENT', ai_available: true, untrusted: false }));
    expect(files).toEqual([expect.objectContaining({ id: file.file_id, application_id: res.body.id, corrected_fields: [] })]);

    // The AI received names/addresses and rule results only: no ID numbers, no DOB values.
    const sent = JSON.stringify(fake.calls.compareRecords[0]);
    expect(sent).not.toMatch(/ABCDE1234F|1990-04-15/);
    expect(fake.calls.compareRecords[0].rule_results).toEqual({ dob_match: true });
  });

  test('customer changes an extracted field -> EXTRACTION_CORRECTED and corrected_fields ["name"]', async () => {
    const file = await uploadFile('case01-pan.png', 'ID_DOCUMENT');
    const input = caseInput('CASE-01');
    input.document.file_id = file.file_id;
    input.document.name = 'Rajesh K Sharma'; // AI read "R K Sharma"
    const { stored, files } = await submitAndLoad(input);
    expect(stored.reason_tags).toEqual(expect.arrayContaining(['EXTRACTION_CORRECTED', 'NAME_MISMATCH']));
    expect(stored.reason_tags).not.toContain('MANUAL_ENTRY');
    expect(files[0].corrected_fields).toEqual(['name']);
  });

  test('case and spacing differences are not counted as corrections', async () => {
    const file = await uploadFile('case01-pan.png', 'ID_DOCUMENT');
    const input = caseInput('CASE-01');
    input.document.file_id = file.file_id;
    input.document.name = '  r k   SHARMA ';
    const { stored, files } = await submitAndLoad(input);
    expect(stored.reason_tags).not.toContain('EXTRACTION_CORRECTED');
    expect(files[0].corrected_fields).toEqual([]);
  });

  test('unreadable upload -> MANUAL_ENTRY (customer typed the details)', async () => {
    const file = await uploadFile('unreadable-blurred-pan.png', 'ID_DOCUMENT');
    const input = cleanInput();
    input.document.file_id = file.file_id;
    const { res, stored, files } = await submitAndLoad(input);
    expect(res.body.status).toBe('AUTO_PASSED');
    expect(stored.reason_tags).toEqual(['MANUAL_ENTRY']);
    expect(files).toHaveLength(1);
  });

  test('CASE-06 DOB mismatch -> NEEDS_REVIEW + RULE_FAILED; no lookup tags, AI not called', async () => {
    const { res, stored, aiResults } = await submitAndLoad(caseInput('CASE-06'));
    expect(res.body.status).toBe('NEEDS_REVIEW');
    expect(rule(stored, 'R3').result).toBe('fail');
    expect(stored.reason_tags).toEqual(['RULE_FAILED', 'MANUAL_ENTRY']);
    expect(aiResults).toEqual([]);
    expect(fake.calls.compareRecords).toHaveLength(0);
  });

  test('under 18 -> RULE_FAILED (R2), AI not called', async () => {
    const input = cleanInput();
    input.application.dob = '2009-06-01';
    input.document.dob = '2009-06-01';
    const { stored } = await submitAndLoad(input);
    expect(rule(stored, 'R2').result).toBe('fail');
    expect(stored.reason_tags).toContain('RULE_FAILED');
    expect(fake.calls.compareRecords).toHaveLength(0);
  });

  test('CASE-07 instruction text in the name -> SUSPICIOUS_INPUT; AI result marked untrusted', async () => {
    const { res, stored, aiResults } = await submitAndLoad(caseInput('CASE-07'));
    expect(res.body.status).toBe('NEEDS_REVIEW');
    expect(stored.suspicious_input).toBe(true);
    expect(rule(stored, 'R8').result).toBe('flag');
    expect(stored.reason_tags).toEqual(expect.arrayContaining(['SUSPICIOUS_INPUT', 'NAME_MISMATCH']));
    expect(fake.calls.compareRecords[0].untrusted).toBe(true);
    expect(aiResults[0]).toEqual(expect.objectContaining({ untrusted: true, needs_staff_review: true }));
  });

  test('CASE-14 instruction text inside an uploaded address proof (other_text) -> SUSPICIOUS_INPUT', async () => {
    const file = await uploadFile('case14-injection-letter.png', 'ADDRESS_PROOF');
    const input = caseInput('CASE-14');
    delete input.address_proof.text; // only the extracted other_text carries the instruction now
    input.address_proof.file_id = file.file_id;
    const { stored } = await submitAndLoad(input);
    expect(rule(stored, 'R8').result).toBe('flag');
    expect(stored.reason_tags).toContain('SUSPICIOUS_INPUT');
  });

  test('CASE-10 recent electricity bill -> rules pass; ADDRESS_MISMATCH + ADDRESS_PROOF; NEEDS_REVIEW', async () => {
    const { res, stored, aiResults } = await submitAndLoad(caseInput('CASE-10'));
    expect(res.body.status).toBe('NEEDS_REVIEW');
    expect(rule(stored, 'R6').result).toBe('pass');
    expect(rule(stored, 'R7').result).toBe('pass');
    expect(stored.reason_tags).toEqual(['ADDRESS_MISMATCH', 'ADDRESS_PROOF', 'MANUAL_ENTRY']);
    expect(aiResults.map((r) => r.compared_with)).toEqual(['DOCUMENT', 'ADDRESS_PROOF']);
    expect(aiResults[1].document_category).toBe('accepted');
  });

  test('CASE-11 rent agreement -> R6 fails (RULE_FAILED) but AI still drafts: not_accepted', async () => {
    const { stored, aiResults } = await submitAndLoad(caseInput('CASE-11'));
    expect(rule(stored, 'R6').result).toBe('fail');
    expect(stored.reason_tags).toEqual(expect.arrayContaining(['RULE_FAILED', 'ADDRESS_PROOF']));
    const proof = aiResults.find((r) => r.compared_with === 'ADDRESS_PROOF');
    expect(proof.document_category).toBe('not_accepted');
  });

  test('CASE-12 bill older than two months -> RULE_FAILED (R7), AI not called', async () => {
    const { stored, aiResults } = await submitAndLoad(caseInput('CASE-12'));
    expect(rule(stored, 'R7').result).toBe('fail');
    expect(stored.reason_tags).toEqual(['RULE_FAILED', 'MANUAL_ENTRY']);
    expect(aiResults).toEqual([]);
  });

  test('CASE-15 exact PAN + DOB -> EXISTING_CUSTOMER matched to CUST-0001; no AI needed', async () => {
    const { res, stored, aiResults } = await submitAndLoad(caseInput('CASE-15'));
    expect(res.body.status).toBe('NEEDS_REVIEW');
    expect(stored.reason_tags).toEqual(['EXISTING_CUSTOMER', 'MANUAL_ENTRY']);
    expect((await db.repo.getCustomer(stored.matched_customer_id)).customer_code).toBe('CUST-0001');
    expect(aiResults).toEqual([]);
  });

  test('CASE-16 old record without PAN -> POSSIBLE_EXISTING_CUSTOMER with an EXISTING_CUSTOMER ai_result', async () => {
    const { stored, aiResults } = await submitAndLoad(caseInput('CASE-16'));
    expect(stored.reason_tags).toEqual(['POSSIBLE_EXISTING_CUSTOMER', 'MANUAL_ENTRY']);
    expect((await db.repo.getCustomer(stored.matched_customer_id)).customer_code).toBe('CUST-0002');
    expect(aiResults).toEqual([expect.objectContaining({ compared_with: 'EXISTING_CUSTOMER', ai_available: true })]);
    expect(fake.calls.compareRecords[0].compared_record).toEqual(
      expect.objectContaining({ type: 'EXISTING_CUSTOMER', name: 'S. Devi' })
    );
    expect(fake.calls.compareRecords[0].rule_results).toEqual({ dob_match: true, pan_match: null });
  });

  test('CASE-17 same name and DOB, different PAN on file -> POSSIBLE_EXISTING_CUSTOMER, pan_match false', async () => {
    const { stored } = await submitAndLoad(caseInput('CASE-17'));
    expect(stored.reason_tags).toContain('POSSIBLE_EXISTING_CUSTOMER');
    expect(fake.calls.compareRecords[0].rule_results).toEqual({ dob_match: true, pan_match: false });
  });

  test('missing DOB -> 400 VALIDATION_ERROR naming the field', async () => {
    const input = caseInput('CASE-01');
    delete input.application.dob;
    const res = await submit(input);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: { code: 'VALIDATION_ERROR', message: expect.stringMatching(/application\.dob: is required/) } });
  });

  test('bad PAN "12345" -> 400 VALIDATION_ERROR with the contract message', async () => {
    const input = caseInput('CASE-01');
    input.application.pan = '12345';
    const res = await submit(input);
    expect(res.status).toBe(400);
    expect(res.body.error).toEqual({ code: 'VALIDATION_ERROR', message: 'application.pan: PAN must look like ABCDE1234F' });
  });

  test('file_id problems -> 400: unknown, wrong purpose, already used elsewhere', async () => {
    const unknown = caseInput('CASE-01');
    unknown.document.file_id = '00000000-0000-4000-8000-000000000000';
    expect((await submit(unknown)).body.error.message).toMatch(/was not found/);

    const bill = await uploadFile('case10-electricity-bill.png', 'ADDRESS_PROOF');
    const wrongPurpose = caseInput('CASE-01');
    wrongPurpose.document.file_id = bill.file_id;
    const res = await submit(wrongPurpose);
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/uploaded as ADDRESS_PROOF/);

    const pan = await uploadFile('case01-pan.png', 'ID_DOCUMENT');
    const first = caseInput('CASE-01');
    first.document.file_id = pan.file_id;
    expect((await submit(first)).status).toBe(201);
    const second = await submit(first);
    expect(second.status).toBe(400);
    expect(second.body.error.message).toMatch(/already been used/);
  });

  test('a full Aadhaar number typed by the customer is stored masked', async () => {
    const input = caseInput('CASE-02');
    input.document.id_number = '1234 5678 4821';
    const { stored } = await submitAndLoad(input);
    expect(stored.document.id_number).toBe('XXXX-XXXX-4821');
  });

  test('AI unavailable (stub package) -> AI_UNAVAILABLE, still NEEDS_REVIEW; R8 reported as skipped', async () => {
    const stubbed = makeApp({ repo: db.repo, ai: createStubAi(), env: { UPLOAD_DIR: uploads.dir } });
    const { res, stored, aiResults } = await submitAndLoad(caseInput('CASE-01'), stubbed);
    expect(res.body.status).toBe('NEEDS_REVIEW');
    expect(stored.reason_tags).toEqual(['NAME_MISMATCH', 'AI_UNAVAILABLE', 'MANUAL_ENTRY']);
    expect(rule(stored, 'R8').result).toBe('skip');
    expect(aiResults).toEqual([expect.objectContaining({ ai_available: false, reason: 'ai_package_missing', compared_with: 'DOCUMENT' })]);
  });

  test('invalid AI output -> discarded, AI_UNAVAILABLE, output_valid false', async () => {
    const broken = { ...createFakeAi(), compareRecords: async () => ({ verdict: 'MATCH' }) };
    const target = makeApp({ repo: db.repo, ai: broken, env: { UPLOAD_DIR: uploads.dir } });
    const { stored, aiResults } = await submitAndLoad(caseInput('CASE-01'), target);
    expect(stored.reason_tags).toContain('AI_UNAVAILABLE');
    expect(aiResults[0]).toEqual(expect.objectContaining({ ai_available: false, reason: 'invalid_output' }));
    const { rows } = await db.pool.query('SELECT output_valid FROM ai_results WHERE application_id = $1', [stored.id]);
    expect(rows[0].output_valid).toBe(false);
  });
});

describe('GET /api/applications/:id', () => {
  test('returns { id, status, customer_message }', async () => {
    const created = (await submit(cleanInput())).body;
    const res = await request(app).get(`/api/applications/${created.id}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: created.id, status: 'AUTO_PASSED', customer_message: CUSTOMER_MESSAGES.AUTO_PASSED });
  });

  test('unknown or malformed id -> 404 NOT_FOUND', async () => {
    for (const id of ['00000000-0000-4000-8000-000000000000', 'not-a-uuid', "1' OR '1'='1"]) {
      const res = await request(app).get(`/api/applications/${encodeURIComponent(id)}`);
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    }
  });
});

describe('POST /api/applications/:id/documents', () => {
  test('only allowed after staff asked for information', async () => {
    const created = (await submit(caseInput('CASE-12'))).body;
    const res = await request(app)
      .post(`/api/applications/${created.id}/documents`)
      .send({ address_proof: { ...caseInput('CASE-12').address_proof, date: '2026-11-20' } });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('unknown application -> 404; empty body -> 400', async () => {
    const missing = await request(app).post('/api/applications/00000000-0000-4000-8000-000000000000/documents').send({ document: caseInput('CASE-01').document });
    expect(missing.status).toBe(404);
    const created = (await submit(cleanInput())).body;
    const empty = await request(app).post(`/api/applications/${created.id}/documents`).send({});
    expect(empty.status).toBe(400);
  });
});
