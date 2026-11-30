'use strict';

const { buildConfig } = require('../../src/config');
const { createApp } = require('../../src/app');
const { getTestDatabaseUrl } = require('./dbGuard');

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

function makeApp(deps = {}) {
  const { env, ...rest } = deps;
  return createApp({ config: testConfig(env), ...rest });
}

module.exports = { STAFF_TOKEN, testConfig, makeApp };
