'use strict';

const express = require('express');
const multer = require('multer');
const { handleUpload } = require('../services/uploads');
const { uploadPurposeSchema, parseOrThrow } = require('../validation/schemas');
const { fileTooLarge, validationError } = require('../errors');

function uploadsRouter(ctx) {
  const router = express.Router();
  const maxMb = ctx.config.maxUploadMb;

  const upload = multer({
    storage: multer.memoryStorage(), // never written anywhere until the type is checked
    limits: { fileSize: Math.floor(maxMb * 1024 * 1024), files: 1, fields: 5, fieldSize: 1024, parts: 10 },
  }).single('file');

  const parseMultipart = (req, res, next) =>
    upload(req, res, (err) => {
      if (!err) return next();
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') return next(fileTooLarge(`The file is larger than ${maxMb} MB.`));
        if (err.code === 'LIMIT_UNEXPECTED_FILE') return next(validationError('Send one file in the "file" field.'));
        return next(validationError('The upload form is not valid.'));
      }
      return next(validationError('The upload could not be read. Send multipart/form-data with "file" and "purpose".'));
    });

  router.post('/', parseMultipart, async (req, res) => {
    const fields = req.body || {};
    const unknown = Object.keys(fields).filter((k) => k !== 'purpose');
    if (unknown.length) throw validationError(`unknown field(s) ${unknown.join(', ')}`);
    if (typeof fields.purpose !== 'string') throw validationError('purpose is required (ID_DOCUMENT or ADDRESS_PROOF).');
    const purpose = parseOrThrow(uploadPurposeSchema, fields.purpose.trim());
    if (!req.file || !req.file.buffer || req.file.buffer.length === 0) {
      throw validationError('Attach a file in the "file" field.');
    }

    const result = await handleUpload(ctx, {
      buffer: req.file.buffer,
      originalName: req.file.originalname,
      purpose,
    });
    res.status(201).json(result);
  });

  return router;
}

module.exports = { uploadsRouter };
