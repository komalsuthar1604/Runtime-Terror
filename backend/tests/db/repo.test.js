'use strict';

const { setupTestDb } = require('../helpers/db');
const { applySchema, loadExistingCustomers, TABLES, SIMILAR_NAME_THRESHOLD } = require('../../src/repo');
const { getCase } = require('../helpers/cases');

let db;
beforeAll(async () => {
  db = await setupTestDb();
});
afterAll(async () => {
  await db.close();
});

const count = async (table) => Number((await db.pool.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n);

function applicationRow(overrides = {}) {
  const c = getCase('CASE-01');
  return {
    name: c.application.name,
    dob: c.application.dob,
    address: c.application.address,
    pan: c.application.pan,
    document: c.document,
    address_proof: null,
    rule_results: [{ id: 'R3', name: 'DOB match', result: 'pass', detail: 'ok' }],
    suspicious_input: false,
    reason_tags: ['NAME_MISMATCH'],
    status: 'NEEDS_REVIEW',
    customer_message: 'Your application is being reviewed.',
    ...overrides,
  };
}

describe('schema', () => {
  test('re-applying the schema is a no-op (idempotent)', async () => {
    await expect(applySchema(db.pool)).resolves.toBeUndefined();
    expect(await count('customers')).toBe(3);
  });

  test('row level security is enabled on every table', async () => {
    const { rows } = await db.pool.query(
      `SELECT relname, relrowsecurity FROM pg_class WHERE relkind = 'r' AND relname = ANY($1)`,
      [TABLES]
    );
    expect(rows).toHaveLength(TABLES.length);
    for (const r of rows) expect(r.relrowsecurity).toBe(true);
  });

  test('pg_trgm is installed', async () => {
    const { rows } = await db.pool.query("SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm'");
    expect(rows).toHaveLength(1);
  });

  test('only masked account numbers can be stored', async () => {
    const customer = await db.repo.findCustomerByPanAndDob('VWXYZ1111A', '1985-06-11');
    await expect(
      db.pool.query(
        "INSERT INTO accounts (customer_id, account_number_masked, type, status) VALUES ($1, '123456784821', 'SAVINGS', 'ACTIVE')",
        [customer.id]
      )
    ).rejects.toThrow(/check constraint/);
  });
});

describe('seed', () => {
  test('seeds 3 customers and 3 accounts, and re-running does not duplicate', async () => {
    expect(await count('customers')).toBe(3);
    expect(await count('accounts')).toBe(3);
    await db.repo.seedCustomers(loadExistingCustomers());
    await db.repo.seedCustomers(loadExistingCustomers());
    expect(await count('customers')).toBe(3);
    expect(await count('accounts')).toBe(3);
  });
});

describe('existing customer lookup', () => {
  test('R9 exact PAN + DOB (CASE-15) -> CUST-0001 with masked accounts', async () => {
    const { application } = getCase('CASE-15');
    const customer = await db.repo.findCustomerByPanAndDob(application.pan, application.dob);
    expect(customer).toEqual(expect.objectContaining({ customer_code: 'CUST-0001', name: 'Vikram Malhotra', dob: '1985-06-11' }));
    expect(await db.repo.getAccounts(customer.id)).toEqual([
      {
        account_masked: 'XXXXXX4821',
        type: 'SAVINGS',
        opened: '2020-02-14',
        last_customer_transaction: '2023-08-30',
        status: 'INOPERATIVE',
      },
    ]);
  });

  test('R9 needs the DOB to match too', async () => {
    expect(await db.repo.findCustomerByPanAndDob('VWXYZ1111A', '1985-06-12')).toBeNull();
  });

  test('R10 CASE-16 "Sunita Devi Kumari" finds "S. Devi" (CUST-0002) at similarity 0.30', async () => {
    const { application } = getCase('CASE-16');
    const found = await db.repo.findSimilarCustomers(application.name, application.dob);
    expect(found.map((c) => c.customer_code)).toEqual(['CUST-0002']);
    expect(found[0].similarity).toBeCloseTo(0.3, 5);
    expect(found[0].similarity).toBeGreaterThanOrEqual(SIMILAR_NAME_THRESHOLD);
  });

  test('R10 CASE-17 same name and DOB -> CUST-0003', async () => {
    const { application } = getCase('CASE-17');
    const found = await db.repo.findSimilarCustomers(application.name, application.dob);
    expect(found.map((c) => c.customer_code)).toEqual(['CUST-0003']);
    expect(found[0].similarity).toBeCloseTo(1, 5);
  });

  test('R10 needs the same DOB and a similar name', async () => {
    expect(await db.repo.findSimilarCustomers('Sunita Devi Kumari', '1978-01-20')).toEqual([]);
    expect(await db.repo.findSimilarCustomers('Zoravar Pillai', '1978-01-19')).toEqual([]);
  });

  test('threshold is a named constant just below the CASE-16 score', () => {
    expect(SIMILAR_NAME_THRESHOLD).toBe(0.25);
  });

  test('input is passed as parameters (SQL injection text is just data)', async () => {
    const found = await db.repo.findSimilarCustomers("x' OR '1'='1", '1978-01-19');
    expect(found).toEqual([]);
    expect(await count('customers')).toBe(3);
  });
});

describe('applications, AI results, decisions, uploads', () => {
  test('save / get / update round-trip keeps JSON, DATE strings and ISO timestamps', async () => {
    const saved = await db.repo.saveApplication(applicationRow());
    expect(saved.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(saved.dob).toBe('1990-04-15');
    expect(saved.document).toEqual(getCase('CASE-01').document);
    expect(saved.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    const updated = await db.repo.updateApplication(saved.id, {
      status: 'APPROVED',
      customer_message: 'Opened',
      reason_tags: ['NAME_MISMATCH', 'MANUAL_ENTRY'],
    });
    expect(updated).toEqual(expect.objectContaining({ status: 'APPROVED', customer_message: 'Opened' }));
    expect(updated.reason_tags).toEqual(['NAME_MISMATCH', 'MANUAL_ENTRY']);
    expect(await db.repo.getApplication(saved.id)).toEqual(updated);
  });

  test('updateApplication rejects columns that are not allowed', async () => {
    const saved = await db.repo.saveApplication(applicationRow());
    await expect(db.repo.updateApplication(saved.id, { pan: 'X' })).rejects.toThrow(/cannot be updated/);
  });

  test('getApplication returns null for an unknown id', async () => {
    expect(await db.repo.getApplication('00000000-0000-4000-8000-000000000000')).toBeNull();
  });

  test('listCases returns CaseSummary rows with the latest available AI result', async () => {
    const a = await db.repo.transaction(async (tx) => {
      const app = await tx.saveApplication(applicationRow({ name: 'Queue Person', status: 'INFO_REQUESTED' }));
      await tx.saveAiResult(app.id, 'DOCUMENT', {
        ai_available: true, suggestion: 'possibly_same', confidence: 'medium', differences: [],
        document_category: 'not_applicable', needs_staff_review: true, customer_message_draft: '',
        model_name: 'm', is_mock: true, untrusted: false,
      });
      await tx.saveAiResult(app.id, 'EXISTING_CUSTOMER', {
        ai_available: true, suggestion: 'likely_same', confidence: 'high', differences: [],
        document_category: 'not_applicable', needs_staff_review: true, customer_message_draft: '',
        model_name: 'm', is_mock: true, untrusted: false,
      });
      await tx.saveAiResult(app.id, 'ADDRESS_PROOF', { ai_available: false, reason: 'timeout', is_mock: false });
      return app;
    });

    const cases = await db.repo.listCases('INFO_REQUESTED');
    expect(cases).toEqual([
      {
        id: a.id,
        name: 'Queue Person',
        status: 'INFO_REQUESTED',
        reason_tags: ['NAME_MISMATCH'],
        ai_suggestion: 'likely_same',
        ai_confidence: 'high',
        created_at: expect.any(String),
      },
    ]);

    const results = await db.repo.listAiResults(a.id);
    expect(results.map((r) => r.compared_with)).toEqual(['DOCUMENT', 'EXISTING_CUSTOMER', 'ADDRESS_PROOF']);
    expect(results[2]).toEqual(expect.objectContaining({ ai_available: false, reason: 'timeout', compared_with: 'ADDRESS_PROOF' }));
  });

  test('a failed transaction rolls back', async () => {
    const before = await count('applications');
    await expect(
      db.repo.transaction(async (tx) => {
        await tx.saveApplication(applicationRow());
        throw new Error('boom');
      })
    ).rejects.toThrow('boom');
    expect(await count('applications')).toBe(before);
  });

  test('decisions are stored with agreed_with_ai', async () => {
    const app = await db.repo.saveApplication(applicationRow());
    await db.repo.saveDecision({
      application_id: app.id, reviewer: 'staff-demo', decision: 'APPROVE', reason: '',
      agreed_with_ai: true, final_customer_message: 'Welcome',
    });
    expect(await db.repo.listDecisions(app.id)).toEqual([
      expect.objectContaining({ decision: 'APPROVE', agreed_with_ai: true, final_customer_message: 'Welcome' }),
    ]);
  });

  test('uploads: save, link once with corrected_fields, cannot be re-linked elsewhere', async () => {
    const upload = await db.repo.saveUpload({
      purpose: 'ID_DOCUMENT', original_name: 'pan.png', mime_type: 'image/png', size_bytes: 10,
      storage_path: 'abc.png', extracted: { ai_available: true, name: 'R K Sharma' }, extraction_valid: true, is_mock: true,
    });
    expect(upload).toEqual(expect.objectContaining({ application_id: null, corrected_fields: [], extraction_valid: true }));

    const first = await db.repo.saveApplication(applicationRow());
    const second = await db.repo.saveApplication(applicationRow());
    const linked = await db.repo.linkUploadToApplication(upload.id, first.id, ['name']);
    expect(linked).toEqual(expect.objectContaining({ application_id: first.id, corrected_fields: ['name'] }));
    expect(await db.repo.linkUploadToApplication(upload.id, second.id, [])).toBeNull();
    expect(await db.repo.listUploadsForApplication(first.id)).toHaveLength(1);
  });
});
