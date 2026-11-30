'use strict';

const { loadConfig } = require('./config');
const { createApp } = require('./app');
const { createRepo } = require('./repo');

const config = loadConfig();

if (!config.databaseUrl) {
  console.error('[backend] DATABASE_URL is not set in the root .env (Supabase connection string). Exiting.');
  process.exit(1);
}
if (!config.staffDemoToken || config.staffDemoToken === 'change-me') {
  console.warn(
    '[warn] STAFF_DEMO_TOKEN is empty or still the placeholder. Set your own value in the root .env ' +
      '(staff endpoints reject every request when it is empty).'
  );
}

const repo = createRepo(config.databaseUrl);
const app = createApp({ config, repo });

const server = app.listen(config.port, () => {
  console.log(
    `[backend] listening on http://localhost:${config.port} (AI_MODE=${config.aiMode}, CORS origin ${config.frontendOrigin})`
  );
});

function shutdown(signal) {
  console.log(`[backend] ${signal} received, closing`);
  server.close(() => repo.close().finally(() => process.exit(0)));
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
