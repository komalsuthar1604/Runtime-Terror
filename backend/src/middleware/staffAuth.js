'use strict';

/**
 * SIMULATED ACCESS CONTROL — prototype only.
 * Staff endpoints require the header `x-staff-token` to equal STAFF_DEMO_TOKEN from .env.
 * A real bank would use staff SSO with roles and audit logging instead.
 */
const crypto = require('crypto');
const { unauthorized } = require('../errors');

// Hash both sides first so timingSafeEqual always compares equal-length buffers
// (and the token length is not leaked through timing).
const digest = (value) => crypto.createHash('sha256').update(String(value), 'utf8').digest();

function createStaffAuth(expectedToken) {
  const configured = typeof expectedToken === 'string' && expectedToken.length > 0;
  const expectedDigest = configured ? digest(expectedToken) : null;

  return function staffAuth(req, res, next) {
    const provided = req.get('x-staff-token');
    if (!configured || typeof provided !== 'string' || provided.length === 0) {
      return next(unauthorized());
    }
    if (!crypto.timingSafeEqual(digest(provided), expectedDigest)) {
      return next(unauthorized());
    }
    return next();
  };
}

module.exports = { createStaffAuth };
