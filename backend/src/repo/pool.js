'use strict';

const { Pool, types } = require('pg');

const POOL_MAX = 5;
const DATE_OID = 1082;

// Return DATE columns as 'YYYY-MM-DD' strings (the contract format) instead of JS Date objects,
// which would shift by the server's time zone.
const poolTypes = {
  getTypeParser(oid, format) {
    if (oid === DATE_OID) return (value) => value;
    return types.getTypeParser(oid, format);
  },
};

/**
 * Pool settings for a Supabase connection string.
 * `sslmode` is removed from the URL because pg would otherwise override the `ssl` option below
 * (pg treats sslmode=require as full certificate verification).
 * `sslmode=disable` is honoured only as an explicit opt-out for a local, non-Supabase database.
 */
function buildPoolConfig(connectionString) {
  if (!connectionString) {
    throw new Error('A database URL is required (DATABASE_URL, or TEST_DATABASE_URL for tests).');
  }
  const url = new URL(connectionString);
  const sslDisabled = url.searchParams.get('sslmode') === 'disable';
  url.searchParams.delete('sslmode');

  return {
    connectionString: url.toString(),
    max: POOL_MAX,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    types: poolTypes,
    // SSL is on for Supabase. PROTOTYPE ONLY: the server certificate is not verified.
    // In production, verify Supabase's CA certificate instead:
    //   ssl: { ca: fs.readFileSync('prod-supabase.crt').toString(), rejectUnauthorized: true }
    ssl: sslDisabled ? false : { rejectUnauthorized: false },
  };
}

function createPool(connectionString) {
  const pool = new Pool(buildPoolConfig(connectionString));
  // An idle client losing its connection must not crash the server.
  pool.on('error', (err) => console.error('[db] idle client error:', err.message));
  return pool;
}

module.exports = { createPool, buildPoolConfig, POOL_MAX };
