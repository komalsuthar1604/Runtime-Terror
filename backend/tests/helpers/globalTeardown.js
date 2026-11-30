'use strict';

// Stops the embedded PostgreSQL started by globalSetup (if any).
module.exports = async function globalTeardown() {
  const embedded = globalThis.__EMBEDDED_PG__;
  if (!embedded) return;
  globalThis.__EMBEDDED_PG__ = undefined;
  try {
    await embedded.server.stop();
  } finally {
    await embedded.db.close();
  }
};
