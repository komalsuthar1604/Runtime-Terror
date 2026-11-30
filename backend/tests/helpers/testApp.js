'use strict';

const { buildConfig } = require('../../src/config');
const { createApp } = require('../../src/app');

const STAFF_TOKEN = 'test-staff-token';

function testConfig(overrides = {}) {
  return buildConfig({
    DB_MODE: 'memory',
    AI_MODE: 'mock',
    STAFF_DEMO_TOKEN: STAFF_TOKEN,
    FRONTEND_ORIGIN: 'http://localhost:3000',
    MAX_UPLOAD_MB: '5',
    ...overrides,
  });
}

function makeApp(deps = {}) {
  return createApp({ config: testConfig(deps.env), ...deps });
}

module.exports = { STAFF_TOKEN, testConfig, makeApp };
