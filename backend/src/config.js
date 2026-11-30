'use strict';

const path = require('path');
const dotenv = require('dotenv');

const BACKEND_ROOT = path.resolve(__dirname, '..');
const ENV_PATH = path.resolve(BACKEND_ROOT, '../.env');

const DB_MODES = ['memory', 'postgres'];

function toNumber(value, fallback) {
  if (value === undefined || value === null || String(value).trim() === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) {
    throw new Error(`Invalid numeric config value: ${value}`);
  }
  return n;
}

/**
 * Build the backend config from an env-like object. Pure: does not read files.
 * Tests call this directly with their own values.
 */
function buildConfig(env = {}) {
  const dbMode = (env.DB_MODE || 'memory').trim().toLowerCase();
  if (!DB_MODES.includes(dbMode)) {
    throw new Error(`DB_MODE must be one of ${DB_MODES.join(', ')} (got "${env.DB_MODE}")`);
  }

  return {
    port: toNumber(env.PORT, 4000),
    dbMode,
    databaseUrl: env.DATABASE_URL || '',
    aiMode: (env.AI_MODE || 'mock').trim().toLowerCase(),
    staffDemoToken: env.STAFF_DEMO_TOKEN || '',
    frontendOrigin: env.FRONTEND_ORIGIN || 'http://localhost:3000',
    // Relative paths are resolved from backend/ (so ./uploads -> backend/uploads, git-ignored).
    uploadDir: path.resolve(BACKEND_ROOT, env.UPLOAD_DIR || './uploads'),
    maxUploadMb: toNumber(env.MAX_UPLOAD_MB, 5),
  };
}

/** Load the root .env into process.env (existing env vars win) and build the config. */
function loadConfig() {
  dotenv.config({ path: ENV_PATH, quiet: true });
  return buildConfig(process.env);
}

module.exports = { buildConfig, loadConfig, ENV_PATH, BACKEND_ROOT };
