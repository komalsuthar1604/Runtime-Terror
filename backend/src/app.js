'use strict';

const express = require('express');
const cors = require('cors');

const { loadConfig } = require('./config');
const { createStaffAuth } = require('./middleware/staffAuth');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');
const { loadAiPackage, wrapAi } = require('./services/aiClient');
const { healthRouter } = require('./routes/health');
const { uploadsRouter } = require('./routes/uploads');
const { applicationsRouter } = require('./routes/applications');
const { reviewRouter } = require('./routes/review');

/**
 * Build the Express app (does not listen). Dependencies are injected:
 *   createApp({ config, repo, ai, now })
 *   - repo: required (createRepo(DATABASE_URL) in server.js; a TEST_DATABASE_URL repo in tests)
 *   - ai:   the ai/ package (loaded from ../ai, stubs if missing); always wrapped by wrapAi
 *   - now:  () => Date, so tests can use a fixed date
 */
function createApp(deps = {}) {
  const config = deps.config || loadConfig();
  if (!deps.repo) throw new Error('createApp needs a repo (see src/repo)');

  const ctx = {
    config,
    repo: deps.repo,
    ai: wrapAi(deps.ai || loadAiPackage()),
    now: deps.now || (() => new Date()),
  };

  const app = express();
  app.disable('x-powered-by');
  app.locals.ctx = ctx;

  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Cache-Control', 'no-store');
    next();
  });

  // CORS: only the frontend's address may call the API from a browser.
  app.use(
    cors({
      origin: config.frontendOrigin,
      methods: ['GET', 'POST'],
      allowedHeaders: ['Content-Type', 'x-staff-token'],
    })
  );

  app.use(express.json({ limit: '100kb' }));

  app.use('/api/health', healthRouter(ctx));
  app.use('/api/uploads', uploadsRouter(ctx));
  app.use('/api/applications', applicationsRouter(ctx));
  app.use('/api/review', createStaffAuth(config.staffDemoToken), reviewRouter(ctx));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
