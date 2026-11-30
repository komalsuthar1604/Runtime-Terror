'use strict';

const { AppError, notFound } = require('../errors');

function notFoundHandler(req, res, next) {
  next(notFound('This endpoint does not exist.'));
}

/** Convert anything thrown into an AppError. Unknown errors become a generic 500. */
function toAppError(err) {
  if (err instanceof AppError) return err;

  // Errors raised by express.json() (body-parser).
  switch (err && err.type) {
    case 'entity.too.large':
      return new AppError(400, 'VALIDATION_ERROR', 'The request body is too large.');
    case 'entity.parse.failed':
      return new AppError(400, 'VALIDATION_ERROR', 'The request body is not valid JSON.');
    case 'encoding.unsupported':
    case 'charset.unsupported':
      return new AppError(400, 'VALIDATION_ERROR', 'The request body encoding is not supported.');
    default:
      return new AppError(500, 'SERVER_ERROR', 'Something went wrong on our side. Please try again.');
  }
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  const appError = toAppError(err);
  if (appError.status >= 500) {
    // Logged on the server only; the client never sees internal details.
    console.error(`[error] ${req.method} ${req.originalUrl}:`, err && err.stack ? err.stack : err);
  }
  if (res.headersSent) return res.end();
  res.status(appError.status).json({ error: { code: appError.code, message: appError.message } });
}

module.exports = { notFoundHandler, errorHandler, toAppError };
