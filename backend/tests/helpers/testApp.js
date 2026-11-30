'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { buildConfig } = require('../../src/config');
const { createApp } = require('../../src/app');
const { getTestDatabaseUrl } = require('./dbGuard');
const { createFakeAi } = require('./fakeAi');
const { FIXED_NOW } = require('./cases');

const STAFF_TOKEN = 'test-staff-token';

function testConfig(overrides = {}) {
  return buildConfig({
    DATABASE_URL: getTestDatabaseUrl(), // never the real DATABASE_URL
    AI_MODE: 'mock',
    STAFF_DEMO_TOKEN: STAFF_TOKEN,
    FRONTEND_ORIGIN: 'http://localhost:3000',
    MAX_UPLOAD_MB: '5',
    ...overrides,
  });
}

/** A fresh temporary UPLOAD_DIR; call cleanup() in afterAll. */
function tempUploadDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kyc-uploads-'));
  return { dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

/**
 * App wired to the test database repo, a contract-checked fake AI and the fixed date 2026-11-30.
 * makeApp({ repo, ai?, now?, env? })
 */
function makeApp({ repo, ai = createFakeAi(), now = () => FIXED_NOW, env } = {}) {
  return createApp({ config: testConfig(env), repo, ai, now });
}

module.exports = { STAFF_TOKEN, testConfig, makeApp, tempUploadDir };
