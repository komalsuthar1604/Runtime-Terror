'use strict';

/**
 * Runs once before all test files.
 * - TEST_DATABASE_URL set (env or root .env): use it, after the safety guard (never DATABASE_URL).
 * - Not set: start an embedded, in-memory PostgreSQL (PGlite, with pg_trgm) on a free local port and point
 *   TEST_DATABASE_URL at it. Nothing is written to disk; globalTeardown stops it.
 */
const net = require('net');
const { loadEnvFile } = require('../../src/config');
const { getTestDatabaseUrl } = require('./dbGuard');

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function startEmbeddedPostgres() {
  const { PGlite } = require('@electric-sql/pglite');
  const { pg_trgm } = require('@electric-sql/pglite/contrib/pg_trgm');
  const { PGLiteSocketServer } = require('@electric-sql/pglite-socket');

  const db = await PGlite.create({ extensions: { pg_trgm } });
  const port = await freePort();
  const server = new PGLiteSocketServer({ db, port, host: '127.0.0.1', maxConnections: 20 });
  await server.start();
  // sslmode=disable: local loopback only (src/repo/pool.js honours it as the local opt-out).
  return { db, server, url: `postgresql://postgres:postgres@127.0.0.1:${port}/postgres?sslmode=disable` };
}

module.exports = async function globalSetup() {
  loadEnvFile(); // existing env vars win; only fills what the root .env provides
  if (process.env.TEST_DATABASE_URL) {
    getTestDatabaseUrl(); // throws (Jest stops) if it is the same database as DATABASE_URL
    return;
  }
  const embedded = await startEmbeddedPostgres();
  globalThis.__EMBEDDED_PG__ = embedded;
  process.env.TEST_DATABASE_URL = embedded.url;
  process.env.KYC_EMBEDDED_TEST_DB = '1';
  console.log(`\n[tests] TEST_DATABASE_URL not set: using embedded PostgreSQL (PGlite) on ${embedded.url.replace(/^.*@/, '')}`);
};
