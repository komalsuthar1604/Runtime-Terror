'use strict';

/**
 * POST /api/uploads logic: check the real file type, store the file under a random name in UPLOAD_DIR
 * (never served statically), ask the AI package to extract the details, save an uploaded_files row.
 * A failed extraction still succeeds (extracted = { ai_available: false, ... }); the customer types the details.
 */
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { detectFileType } = require('./fileType');
const { unsupportedFile } = require('../errors');

const MAX_ORIGINAL_NAME = 200;

/** Keep only a safe display name: no directories, no control characters, limited length. */
function safeOriginalName(name) {
  const base = String(name || '')
    .split(/[\\/]/)
    .pop()
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim();
  return (base || 'upload').slice(0, MAX_ORIGINAL_NAME);
}

async function handleUpload(ctx, { buffer, originalName, purpose }) {
  const type = detectFileType(buffer);
  if (!type) throw unsupportedFile('Only JPEG, PNG or PDF files can be uploaded.');

  const { config, repo, ai } = ctx;
  await fs.mkdir(config.uploadDir, { recursive: true });
  const storageName = `${crypto.randomUUID()}.${type.ext}`;
  const fullPath = path.join(config.uploadDir, storageName);
  await fs.writeFile(fullPath, buffer, { flag: 'wx', mode: 0o600 });

  try {
    const extracted = await ai.extractDocument({ buffer, mime_type: type.mime, purpose });
    const row = await repo.saveUpload({
      purpose,
      original_name: safeOriginalName(originalName),
      mime_type: type.mime,
      size_bytes: buffer.length,
      storage_path: storageName,
      extracted,
      extraction_valid: extracted.ai_available === true,
      is_mock: Boolean(extracted.is_mock),
    });
    return { file_id: row.id, purpose: row.purpose, extracted: row.extracted };
  } catch (err) {
    // Do not leave an orphan file behind if the database write failed.
    await fs.unlink(fullPath).catch(() => {});
    throw err;
  }
}

module.exports = { handleUpload, safeOriginalName };
