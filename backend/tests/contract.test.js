'use strict';

// Contract-shape smoke tests: every endpoint answers with the shapes in docs/build-contract.md.
const path = require('path');
const request = require('supertest');
const { makeApp, STAFF_TOKEN } = require('./helpers/testApp');

const SAMPLE_PAN = path.resolve(__dirname, '../../data/samples/documents/case01-pan.png');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const expectErrorShape = (res, status, code) => {
  expect(res.status).toBe(status);
  expect(res.body).toEqual({ error: { code, message: expect.any(String) } });
};

describe('contract shapes', () => {
  let app;
  beforeAll(() => {
    app = makeApp();
  });

  test('GET /api/health', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  test('POST /api/uploads returns 201 { file_id, purpose, extracted }', async () => {
    const res = await request(app).post('/api/uploads').field('purpose', 'ID_DOCUMENT').attach('file', SAMPLE_PAN);
    expect(res.status).toBe(201);
    expect(res.body.file_id).toMatch(UUID_RE);
    expect(res.body.purpose).toBe('ID_DOCUMENT');
    expect(res.body.extracted).toEqual(expect.objectContaining({ ai_available: expect.any(Boolean) }));
  });

  test('CORS allows only the frontend origin', async () => {
    const res = await request(app).get('/api/health').set('Origin', 'http://localhost:3000');
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3000');
  });

  test('unknown route -> 404 NOT_FOUND in the contract shape', async () => {
    expectErrorShape(await request(app).get('/api/nope'), 404, 'NOT_FOUND');
  });

  test('malformed JSON -> 400 VALIDATION_ERROR', async () => {
    const res = await request(app)
      .post('/api/applications')
      .set('Content-Type', 'application/json')
      .send('{"application": ');
    expectErrorShape(res, 400, 'VALIDATION_ERROR');
  });

  describe('staff endpoints need the staff token', () => {
    const staffRequests = [
      ['get', '/api/review/cases'],
      ['get', '/api/review/cases/3f1c2b6e-8a4d-4e0f-9b1a-2c3d4e5f6a7b'],
      ['post', '/api/review/cases/3f1c2b6e-8a4d-4e0f-9b1a-2c3d4e5f6a7b/decision'],
      ['get', '/api/review/files/9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d'],
    ];

    test.each(staffRequests)('%s %s without token -> 401', async (method, url) => {
      expectErrorShape(await request(app)[method](url), 401, 'UNAUTHORIZED');
    });

    test.each(staffRequests)('%s %s with a wrong token -> 401', async (method, url) => {
      expectErrorShape(await request(app)[method](url).set('x-staff-token', 'wrong'), 401, 'UNAUTHORIZED');
    });
  });

  test('GET /api/review/cases returns { cases: [CaseSummary] }', async () => {
    const res = await request(app).get('/api/review/cases').set('x-staff-token', STAFF_TOKEN);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.cases)).toBe(true);
  });
});
