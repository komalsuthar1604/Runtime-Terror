'use strict';

// MILESTONE 1 STUB — parses the multipart form but does not check or store the file yet.
const express = require('express');
const multer = require('multer');
const stubs = require('../stubs/contractExamples');

function uploadsRouter(ctx) {
  const router = express.Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: ctx.config.maxUploadMb * 1024 * 1024, files: 1 },
  });

  router.post('/', upload.single('file'), (req, res) => {
    const purpose = req.body && req.body.purpose === 'ADDRESS_PROOF' ? 'ADDRESS_PROOF' : 'ID_DOCUMENT';
    res.status(201).json({ file_id: stubs.newId(), purpose, extracted: stubs.extraction(purpose) });
  });

  return router;
}

module.exports = { uploadsRouter };
