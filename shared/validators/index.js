'use strict';

const mongoose = require('mongoose');
const { PREDICTION_BUCKETS } = require('../constants');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isValidEmail(email) {
  return typeof email === 'string' && EMAIL_REGEX.test(email.trim().toLowerCase());
}

function isStrongPassword(password) {
  return typeof password === 'string' && password.length >= 8 && password.length <= 128;
}

function isValidObjectId(id) {
  return typeof id === 'string' && mongoose.Types.ObjectId.isValid(id);
}

function sanitizeString(value, maxLength = 500) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

function isValidPredictionBucket(bucket) {
  return typeof bucket === 'string' && PREDICTION_BUCKETS.includes(bucket);
}

function isValidPositiveInt(val, min = 0, max = 100000) {
  const num = Number(val);
  return Number.isInteger(num) && num >= min && num <= max;
}

function validateSignupInput(body = {}) {
  const errors = [];
  const name = sanitizeString(body.name, 80);
  const email = sanitizeString(body.email, 160).toLowerCase();
  const password = body.password;

  if (!name || name.length < 2) errors.push('Name must be at least 2 characters.');
  if (!isValidEmail(email)) errors.push('Valid email address is required.');
  if (!isStrongPassword(password)) errors.push('Password must be between 8 and 128 characters.');

  return { valid: errors.length === 0, errors, data: { name, email, password } };
}

function validateLoginInput(body = {}) {
  const errors = [];
  const email = sanitizeString(body.email, 160).toLowerCase();
  const password = typeof body.password === 'string' ? body.password : '';

  if (!isValidEmail(email)) errors.push('Valid email address is required.');
  if (!password) errors.push('Password is required.');

  return { valid: errors.length === 0, errors, data: { email, password } };
}

function validatePredictionInput(body = {}) {
  const errors = [];
  const matchId = sanitizeString(body.matchId, 100);
  const inningsNumber = Number(body.inningsNumber);
  const overNumber = Number(body.overNumber);
  const bucket = sanitizeString(body.bucket, 10);

  if (!matchId) errors.push('matchId is required.');
  if (!Number.isInteger(inningsNumber) || inningsNumber < 1 || inningsNumber > 4) {
    errors.push('inningsNumber must be an integer between 1 and 4.');
  }
  if (!Number.isInteger(overNumber) || overNumber < 1 || overNumber > 50) {
    errors.push('overNumber must be an integer between 1 and 50.');
  }
  if (!isValidPredictionBucket(bucket)) {
    errors.push(`bucket must be one of: ${PREDICTION_BUCKETS.join(', ')}.`);
  }

  return {
    valid: errors.length === 0,
    errors,
    data: { matchId, inningsNumber, overNumber, bucket },
  };
}

function validateChatInput(body = {}) {
  const errors = [];
  const matchId = sanitizeString(body.matchId, 100);
  const message = sanitizeString(body.message, 500);

  if (!matchId) errors.push('matchId is required.');
  if (!message || message.length < 1) errors.push('Message cannot be empty.');
  if (typeof body.message === 'string' && body.message.trim().length > 500) {
    errors.push('Message cannot exceed 500 characters.');
  }

  return { valid: errors.length === 0, errors, data: { matchId, message } };
}

module.exports = {
  isValidEmail,
  isStrongPassword,
  isValidObjectId,
  sanitizeString,
  isValidPredictionBucket,
  isValidPositiveInt,
  validateSignupInput,
  validateLoginInput,
  validatePredictionInput,
  validateChatInput,
};

