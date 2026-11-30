'use strict';

// Customer endpoints (no login: application ids are random UUIDs).
const express = require('express');
const { submitApplication, getApplicationStatus, resubmitDocuments } = require('../services/onboarding');

function applicationsRouter(ctx) {
  const router = express.Router();

  router.post('/', async (req, res) => {
    res.status(201).json(await submitApplication(ctx, req.body));
  });

  router.get('/:id', async (req, res) => {
    res.json(await getApplicationStatus(ctx, req.params.id));
  });

  router.post('/:id/documents', async (req, res) => {
    res.json(await resubmitDocuments(ctx, req.params.id, req.body));
  });

  return router;
}

module.exports = { applicationsRouter };
