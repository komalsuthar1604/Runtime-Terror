'use strict';

/**
 * Tests only ever use TEST_DATABASE_URL (a separate Supabase project), never DATABASE_URL.
 * We compare host + port + user + database name, not the raw strings: Supabase pooler URLs share
 * one host per region and differ only in the user (postgres.<project-ref>), and the same database
 * can be written with different query parameters.
 */
const { loadEnvFile } = require('../../src/config');

function identity(urlString) {
  const url = new URL(urlString);
  return [
    url.hostname.toLowerCase(),
    url.port || '5432',
    decodeURIComponent(url.username),
    decodeURIComponent(url.pathname.replace(/^\//, '')) || 'postgres',
  ].join('|');
}

function getTestDatabaseUrl() {
  loadEnvFile();
  const testUrl = process.env.TEST_DATABASE_URL;
  const mainUrl = process.env.DATABASE_URL;

  if (!testUrl) {
    throw new Error(
      'Refusing to run tests: TEST_DATABASE_URL is not set. Point it at a SEPARATE Supabase project ' +
        '(tests TRUNCATE every table).'
    );
  }
  let testId;
  try {
    testId = identity(testUrl);
  } catch {
    throw new Error('Refusing to run tests: TEST_DATABASE_URL is not a valid postgres URL.');
  }
  if (mainUrl) {
    let mainId = null;
    try {
      mainId = identity(mainUrl);
    } catch {
      // An unparseable DATABASE_URL cannot be the same database.
    }
    if (testUrl === mainUrl || testId === mainId) {
      throw new Error(
        'Refusing to run tests: TEST_DATABASE_URL points at the same database as DATABASE_URL. ' +
          'Tests TRUNCATE every table; use a separate Supabase project.'
      );
    }
  }
  // Checked: now hide the real database URL from the rest of the test run.
  delete process.env.DATABASE_URL;
  return testUrl;
}

module.exports = { getTestDatabaseUrl, identity };
