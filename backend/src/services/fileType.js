'use strict';

/**
 * Detect the real file type from its first bytes (rule R8b). The file name and the browser's
 * mime type are never trusted.
 */
const SIGNATURES = [
  { mime: 'image/jpeg', ext: 'jpg', bytes: [0xff, 0xd8, 0xff] },
  { mime: 'image/png', ext: 'png', bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { mime: 'application/pdf', ext: 'pdf', bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] }, // "%PDF-"
];

/** @returns {{ mime: string, ext: string } | null} */
function detectFileType(buffer) {
  if (!Buffer.isBuffer(buffer)) return null;
  for (const sig of SIGNATURES) {
    if (buffer.length >= sig.bytes.length && sig.bytes.every((b, i) => buffer[i] === b)) {
      return { mime: sig.mime, ext: sig.ext };
    }
  }
  return null;
}

module.exports = { detectFileType, SIGNATURES };
