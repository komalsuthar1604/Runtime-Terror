'use strict';

const fs = require('fs');
const path = require('path');
const request = require('supertest');
const { setupTestDb } = require('../helpers/db');
const { makeApp, tempUploadDir, STAFF_TOKEN } = require('../helpers/testApp');
const { createFakeAi } = require('../helpers/fakeAi');
const { createStubAi } = require('../../src/services/aiClient');
const { documentPath } = require('../helpers/cases');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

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

const filesOnDisk = () => fs.readdirSync(uploads.dir);
const upload = (target, purpose, file, name) => {
  const req = request(target).post('/api/uploads');
  if (purpose !== undefined) req.field('purpose', purpose);
  return Buffer.isBuffer(file) ? req.attach('file', file, name) : req.attach('file', file);
};
const expectError = (res, status, code) => {
  expect(res.status).toBe(status);
  expect(res.body).toEqual({ error: { code, message: expect.any(String) } });
};

describe('POST /api/uploads', () => {
  test('sample PAN (CASE-01) -> 201 with extracted name "R K Sharma"', async () => {
    const res = await upload(app, 'ID_DOCUMENT', documentPath('case01-pan.png'));
    expect(res.status).toBe(201);
    expect(Object.keys(res.body).sort()).toEqual(['extracted', 'file_id', 'purpose']);
    expect(res.body.file_id).toMatch(UUID_RE);
    expect(res.body.purpose).toBe('ID_DOCUMENT');
    expect(res.body.extracted).toEqual(
      expect.objectContaining({ ai_available: true, doc_type: 'PAN', name: 'R K Sharma', dob: '1990-04-15', is_mock: true })
    );

    const row = await db.repo.getUpload(res.body.file_id);
    expect(row).toEqual(
      expect.objectContaining({ purpose: 'ID_DOCUMENT', mime_type: 'image/png', original_name: 'case01-pan.png', extraction_valid: true, is_mock: true, application_id: null })
    );
    // Stored under a random UUID name, not the original name.
    expect(row.storage_path).toMatch(/^[0-9a-f-]{36}\.png$/);
    expect(filesOnDisk()).toContain(row.storage_path);
    expect(fs.readFileSync(path.join(uploads.dir, row.storage_path))).toEqual(fs.readFileSync(documentPath('case01-pan.png')));
  });

  test('Aadhaar extraction keeps only the last 4 digits', async () => {
    const res = await upload(app, 'ID_DOCUMENT', documentPath('case02-aadhaar.png'));
    expect(res.status).toBe(201);
    expect(res.body.extracted.id_number).toBe('XXXX-XXXX-4821');
  });

  test('unreadable document -> 201, readability unreadable, all fields null', async () => {
    const res = await upload(app, 'ID_DOCUMENT', documentPath('unreadable-blurred-pan.png'));
    expect(res.status).toBe(201);
    expect(res.body.extracted).toEqual(expect.objectContaining({ readability: 'unreadable', name: null, dob: null, id_number: null }));
  });

  test('PDF and JPEG are accepted by content', async () => {
    const pdf = await upload(app, 'ADDRESS_PROOF', Buffer.from('%PDF-1.4\n%fake\n'), 'bill.pdf');
    expect(pdf.status).toBe(201);
    expect((await db.repo.getUpload(pdf.body.file_id)).mime_type).toBe('application/pdf');
    const jpg = await upload(app, 'ADDRESS_PROOF', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), 'bill.jpg');
    expect(jpg.status).toBe(201);
    expect((await db.repo.getUpload(jpg.body.file_id)).storage_path).toMatch(/\.jpg$/);
  });

  test('a text file renamed .png -> 400 UNSUPPORTED_FILE and nothing is stored', async () => {
    const before = filesOnDisk().length;
    const res = await upload(app, 'ID_DOCUMENT', Buffer.from('just some text, not an image'), 'pan.png');
    expectError(res, 400, 'UNSUPPORTED_FILE');
    expect(filesOnDisk()).toHaveLength(before);
  });

  test('a file over MAX_UPLOAD_MB -> 400 FILE_TOO_LARGE', async () => {
    const big = Buffer.concat([PNG_HEADER, Buffer.alloc(5 * 1024 * 1024)]);
    const before = filesOnDisk().length;
    const res = await upload(app, 'ID_DOCUMENT', big, 'big.png');
    expectError(res, 400, 'FILE_TOO_LARGE');
    expect(filesOnDisk()).toHaveLength(before);
  });

  test('purpose must be ID_DOCUMENT or ADDRESS_PROOF', async () => {
    expectError(await upload(app, 'SELFIE', documentPath('case01-pan.png')), 400, 'VALIDATION_ERROR');
    expectError(await upload(app, undefined, documentPath('case01-pan.png')), 400, 'VALIDATION_ERROR');
  });

  test('missing file, extra fields or a second file -> 400 VALIDATION_ERROR', async () => {
    expectError(await request(app).post('/api/uploads').field('purpose', 'ID_DOCUMENT'), 400, 'VALIDATION_ERROR');
    expectError(
      await request(app).post('/api/uploads').field('purpose', 'ID_DOCUMENT').field('approved', 'yes').attach('file', documentPath('case01-pan.png')),
      400,
      'VALIDATION_ERROR'
    );
    expectError(
      await request(app).post('/api/uploads').field('purpose', 'ID_DOCUMENT').attach('other', documentPath('case01-pan.png')),
      400,
      'VALIDATION_ERROR'
    );
  });

  test('original file names are reduced to a safe display name', async () => {
    const res = await upload(app, 'ID_DOCUMENT', fs.readFileSync(documentPath('case01-pan.png')), '..\\..\\evil.png');
    expect(res.status).toBe(201);
    expect((await db.repo.getUpload(res.body.file_id)).original_name).toBe('evil.png');
  });

  test('extraction failure still returns 201 with ai_available false', async () => {
    const down = makeApp({ repo: db.repo, ai: createFakeAi({ extractAvailable: false }), env: { UPLOAD_DIR: uploads.dir } });
    const res = await upload(down, 'ID_DOCUMENT', documentPath('case01-pan.png'));
    expect(res.status).toBe(201);
    expect(res.body.extracted).toEqual({ ai_available: false, reason: 'test_unavailable', is_mock: true });
    expect((await db.repo.getUpload(res.body.file_id)).extraction_valid).toBe(false);
  });

  test('AI package missing (stubs) -> 201 with reason ai_package_missing', async () => {
    const stubbed = makeApp({ repo: db.repo, ai: createStubAi(), env: { UPLOAD_DIR: uploads.dir } });
    const res = await upload(stubbed, 'ID_DOCUMENT', documentPath('case01-pan.png'));
    expect(res.status).toBe(201);
    expect(res.body.extracted).toEqual({ ai_available: false, reason: 'ai_package_missing', is_mock: false });
  });

  test('invalid AI output is discarded -> ai_available false, invalid_output', async () => {
    const broken = { ...createFakeAi(), extractDocument: async () => ({ name: 'R K Sharma', approve: true }) };
    const res = await upload(makeApp({ repo: db.repo, ai: broken, env: { UPLOAD_DIR: uploads.dir } }), 'ID_DOCUMENT', documentPath('case01-pan.png'));
    expect(res.status).toBe(201);
    expect(res.body.extracted).toEqual(expect.objectContaining({ ai_available: false, reason: 'invalid_output' }));
  });

  test('uploads are never served statically', async () => {
    const res = await upload(app, 'ID_DOCUMENT', documentPath('case01-pan.png'));
    const row = await db.repo.getUpload(res.body.file_id);
    for (const url of [`/uploads/${row.storage_path}`, `/${row.storage_path}`, `/api/uploads/${row.storage_path}`]) {
      expect((await request(app).get(url)).status).toBe(404);
    }
  });
});

describe('GET /api/review/files/:file_id', () => {
  let fileId;
  beforeAll(async () => {
    fileId = (await upload(app, 'ID_DOCUMENT', documentPath('case01-pan.png'))).body.file_id;
  });

  test('without the staff token -> 401', async () => {
    expectError(await request(app).get(`/api/review/files/${fileId}`), 401, 'UNAUTHORIZED');
  });

  test('with the token -> the file, its content type, inline', async () => {
    const res = await request(app).get(`/api/review/files/${fileId}`).set('x-staff-token', STAFF_TOKEN).buffer(true);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['content-disposition']).toBe('inline; filename="case01-pan.png"');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.from(res.body)).toEqual(fs.readFileSync(documentPath('case01-pan.png')));
  });

  test('unknown or malformed id -> 404 NOT_FOUND', async () => {
    expectError(await request(app).get('/api/review/files/00000000-0000-4000-8000-000000000000').set('x-staff-token', STAFF_TOKEN), 404, 'NOT_FOUND');
    expectError(await request(app).get('/api/review/files/not-a-uuid').set('x-staff-token', STAFF_TOKEN), 404, 'NOT_FOUND');
  });

  test('row exists but the file is gone from disk -> 404 NOT_FOUND', async () => {
    const res = await upload(app, 'ID_DOCUMENT', documentPath('case01-pan.png'));
    const row = await db.repo.getUpload(res.body.file_id);
    fs.unlinkSync(path.join(uploads.dir, row.storage_path));
    expectError(await request(app).get(`/api/review/files/${row.id}`).set('x-staff-token', STAFF_TOKEN), 404, 'NOT_FOUND');
  });
});
