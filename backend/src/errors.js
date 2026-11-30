'use strict';

/** An error that maps directly to the contract error shape { error: { code, message } }. */
class AppError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
  }
}

const validationError = (message) => new AppError(400, 'VALIDATION_ERROR', message);
const unsupportedFile = (message) => new AppError(400, 'UNSUPPORTED_FILE', message);
const fileTooLarge = (message) => new AppError(400, 'FILE_TOO_LARGE', message);
const unauthorized = (message = 'A valid staff token is required.') =>
  new AppError(401, 'UNAUTHORIZED', message);
const notFound = (message = 'Not found.') => new AppError(404, 'NOT_FOUND', message);

module.exports = { AppError, validationError, unsupportedFile, fileTooLarge, unauthorized, notFound };
