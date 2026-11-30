'use strict';

// Runs once before any test file. Throws (and Jest stops) if the test database is unsafe to use.
const { getTestDatabaseUrl } = require('./dbGuard');

module.exports = async function globalSetup() {
  getTestDatabaseUrl();
};
