'use strict';

// Staff endpoints. Mounted behind staffAuth in app.js (SIMULATED access control: x-staff-token).
const express = require('express');
const { listCases, getCaseDetail, recordDecision } = require('../services/review');
const { isUuid } = require('../validation/schemas');
const { notFound } = require('../errors');

/** ASCII-only file name for the Content-Disposition header. */
const headerFileName = (name) => String(name || 'document').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 100);

function reviewRouter(ctx) {
  const router = express.Router();

  router.get('/cases', async (req, res) => {
    res.json(await listCases(ctx, req.query));
  });

  router.get('/cases/:id', async (req, res) => {
    res.json(await getCaseDetail(ctx, req.params.id));
  });

  router.post('/cases/:id/decision', async (req, res) => {
    res.json(await recordDecision(ctx, req.params.id, req.body));
  });

  // Send an uploaded document to staff. Files are only reachable through this endpoint.
  router.get('/files/:file_id', async (req, res, next) => {
    if (!isUuid(req.params.file_id)) throw notFound('File not found.');
    const upload = await ctx.repo.getUpload(req.params.file_id);
    if (!upload) throw notFound('File not found.');

    res.sendFile(
      upload.storage_path,
      {
        root: ctx.config.uploadDir, // storage_path is a bare random file name; root blocks path traversal
        dotfiles: 'deny',
        headers: {
          'Content-Type': upload.mime_type,
          'Content-Disposition': `inline; filename="${headerFileName(upload.original_name)}"`,
        },
      },
      (err) => {
        if (!err) return;
        if (err.code === 'ENOENT' || err.status === 404) return next(notFound('File not found.'));
        return next(err);
      }
    );
  });

  return router;
}

module.exports = { reviewRouter };
