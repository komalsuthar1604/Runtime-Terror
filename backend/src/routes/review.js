'use strict';

// MILESTONE 1 STUB — contract-shaped responses. Mounted behind staffAuth in app.js.
const path = require('path');
const express = require('express');
const stubs = require('../stubs/contractExamples');

const SAMPLE_FILE = path.resolve(__dirname, '../../../data/samples/documents/case01-pan.png');

const DECISION_STATUS = {
  APPROVE: 'APPROVED',
  REQUEST_INFO: 'INFO_REQUESTED',
  REJECT: 'REJECTED',
  REACTIVATE: 'REACTIVATION_OFFERED',
};

function reviewRouter() {
  const router = express.Router();

  router.get('/cases', (req, res) => {
    res.json({ cases: [stubs.caseSummary] });
  });

  router.get('/cases/:id', (req, res) => {
    res.json({ ...stubs.caseDetail, id: req.params.id });
  });

  router.post('/cases/:id/decision', (req, res) => {
    const decision = req.body && req.body.decision;
    res.json({ id: req.params.id, status: DECISION_STATUS[decision] || 'APPROVED' });
  });

  router.get('/files/:file_id', (req, res, next) => {
    res.set('Content-Disposition', 'inline; filename="pan.png"');
    res.sendFile(SAMPLE_FILE, { headers: { 'Content-Type': 'image/png' } }, (err) => err && next(err));
  });

  return router;
}

module.exports = { reviewRouter };
