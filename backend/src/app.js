'use strict';

const express = require('express');
const cors = require('cors');

const { loadConfig } = require('./config');
const { createStaffAuth } = require('./middleware/staffAuth');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');
const { healthRouter } = require('./routes/health');
const { uploadsRouter } = require('./routes/uploads');
const { applicationsRouter } = require('./routes/applications');
const { reviewRouter } = require('./routes/review');

/**
 * Build the Express app (does not listen). Dependencies are injected:
 *   createApp({ config, repo })   repo = createPgRepo(...) (see src/repo); tests pass a test-database repo.
 */
function createApp(deps = {}) {
  const config = deps.config || loadConfig();
  const ctx = { config, repo: deps.repo || null };

  const app = express();
  app.disable('x-powered-by');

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
