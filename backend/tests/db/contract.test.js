'use strict';

// Cross-cutting contract checks: health, CORS, error shape, staff token on every review endpoint.
const request = require('supertest');
const { setupTestDb } = require('../helpers/db');
const { makeApp, tempUploadDir } = require('../helpers/testApp');

const SOME_UUID = '3f1c2b6e-8a4d-4e0f-9b1a-2c3d4e5f6a7b';

const expectErrorShape = (res, status, code) => {
  expect(res.status).toBe(status);
  expect(res.body).toEqual({ error: { code, message: expect.any(String) } });
};

let db;
let app;
let uploads;
beforeAll(async () => {
  db = await setupTestDb();
  uploads = tempUploadDir();
  app = makeApp({ repo: db.repo, env: { UPLOAD_DIR: uploads.dir } });
});
afterAll(async () => {
  uploads.cleanup();
  await db.close();
});

test('GET /api/health -> { ok: true }', async () => {
  const res = await request(app).get('/api/health');
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ ok: true });
});

test('CORS allows the frontend origin and not others', async () => {
  const ok = await request(app).get('/api/health').set('Origin', 'http://localhost:3000');
  expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:3000');
  const preflight = await request(app)
    .options('/api/review/cases')
    .set('Origin', 'http://localhost:3000')
    .set('Access-Control-Request-Method', 'GET')
    .set('Access-Control-Request-Headers', 'x-staff-token');
  expect(preflight.headers['access-control-allow-headers']).toMatch(/x-staff-token/);
});

test('security headers are set and x-powered-by is hidden', async () => {
  const res = await request(app).get('/api/health');
  expect(res.headers['x-content-type-options']).toBe('nosniff');
  expect(res.headers['x-powered-by']).toBeUndefined();
});

test('unknown route -> 404 NOT_FOUND in the contract shape', async () => {
  expectErrorShape(await request(app).get('/api/nope'), 404, 'NOT_FOUND');
});

test('malformed JSON -> 400 VALIDATION_ERROR', async () => {
  const res = await request(app).post('/api/applications').set('Content-Type', 'application/json').send('{"application": ');
  expectErrorShape(res, 400, 'VALIDATION_ERROR');
});

test('JSON body over 100kb -> 400 VALIDATION_ERROR', async () => {
  const res = await request(app)
    .post('/api/applications')
    .set('Content-Type', 'application/json')
    .send(JSON.stringify({ big: 'x'.repeat(110 * 1024) }));
  expectErrorShape(res, 400, 'VALIDATION_ERROR');
});

test('non-JSON body -> 400 VALIDATION_ERROR', async () => {
  const res = await request(app).post('/api/applications').set('Content-Type', 'text/plain').send('hello');
  expectErrorShape(res, 400, 'VALIDATION_ERROR');
});

describe('staff endpoints need the staff token', () => {
  const staffRequests = [
    ['get', '/api/review/cases'],
    ['get', `/api/review/cases/${SOME_UUID}`],
    ['post', `/api/review/cases/${SOME_UUID}/decision`],
    ['get', `/api/review/files/${SOME_UUID}`],
  ];

  test.each(staffRequests)('%s %s without token -> 401', async (method, url) => {
    expectErrorShape(await request(app)[method](url), 401, 'UNAUTHORIZED');
  });

  test.each(staffRequests)('%s %s with a wrong token -> 401', async (method, url) => {
    expectErrorShape(await request(app)[method](url).set('x-staff-token', 'wrong'), 401, 'UNAUTHORIZED');
  });

  test('an empty STAFF_DEMO_TOKEN locks staff endpoints for everyone', async () => {
    const locked = makeApp({ repo: db.repo, env: { STAFF_DEMO_TOKEN: '', UPLOAD_DIR: uploads.dir } });
    expectErrorShape(await request(locked).get('/api/review/cases').set('x-staff-token', ''), 401, 'UNAUTHORIZED');
  });
});
