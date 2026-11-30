'use strict';

// MILESTONE 1 STUB — contract-shaped responses, no validation or storage yet.
const express = require('express');
const stubs = require('../stubs/contractExamples');

function applicationsRouter() {
  const router = express.Router();

  router.post('/', (req, res) => {
    res.status(201).json({
      id: stubs.newId(),
      status: 'NEEDS_REVIEW',
      customer_message: stubs.MESSAGES.NEEDS_REVIEW,
    });
  });

  router.get('/:id', (req, res) => {
    res.json({ id: req.params.id, status: 'NEEDS_REVIEW', customer_message: stubs.MESSAGES.NEEDS_REVIEW });
  });

  router.post('/:id/documents', (req, res) => {
    res.json({ id: req.params.id, status: 'NEEDS_REVIEW' });
  });

  return router;
}

module.exports = { applicationsRouter };
