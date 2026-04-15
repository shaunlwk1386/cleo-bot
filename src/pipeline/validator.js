'use strict';

const { STATUS, REVIEW_THRESHOLD } = require('../config/status');
const { parseDate }                = require('../utils/date');
const { normalizeCurrency }        = require('../utils/currency');
const logger                       = require('../utils/logger');

/**
 * VALIDATOR
 *
 * Normalizes and validates extracted fields against a domain schema.
 * Domain-agnostic — reads the schema to know field types and required flags,
 * then calls the domain's own validate() for any custom rules.
 *
 * Returns:
 *   fields        — normalized field values (domain validate() may also mutate these)
 *   status        — 'parsed' or 'needs_review'
 *   warnings      — array of warning strings
 *   missingFields — array of field keys that are required but absent
 */
function validate(extracted, domain) {
  const warnings = [];
  const fields   = { ...extracted };

  // ── Type normalization ─────────────────────────────────────────────────────
  for (const fieldDef of domain.schema) {
    if (!fieldDef.extractable) continue;
    const raw = fields[fieldDef.key];
    if (raw == null || raw === '') continue;

    switch (fieldDef.type) {
      case 'date': {
        const normalized = parseDate(String(raw));
        if (normalized) {
          fields[fieldDef.key] = normalized;
        } else {
          warnings.push(`Could not parse ${fieldDef.key}: "${raw}"`);
          fields[fieldDef.key] = null;
        }
        break;
      }

      case 'time': {
        const match = String(raw).match(/(\d{1,2}):(\d{2})/);
        if (match) {
          fields[fieldDef.key] = `${String(match[1]).padStart(2, '0')}:${match[2]}`;
        } else {
          warnings.push(`Could not parse ${fieldDef.key}: "${raw}"`);
          fields[fieldDef.key] = null;
        }
        break;
      }

      case 'number': {
        const num = parseFloat(raw);
        if (isNaN(num) || num < 0) {
          warnings.push(`Invalid number for ${fieldDef.key}: "${raw}"`);
          fields[fieldDef.key] = null;
        } else {
          fields[fieldDef.key] = Math.round(num * 100) / 100;
        }
        break;
      }

      case 'string': {
        if (fieldDef.key === 'currency') {
          fields[fieldDef.key] = normalizeCurrency(raw);
        }
        break;
      }
    }
  }

  // ── Domain-specific rules ──────────────────────────────────────────────────
  // Runs before required-field check so domain can normalize platform names etc.
  // Domain validate() may also mutate fields (e.g. set is_high_fare, fare_tier).
  if (typeof domain.validate === 'function') {
    const domainWarnings = domain.validate(fields);
    warnings.push(...domainWarnings);
  }

  // ── Required field check ───────────────────────────────────────────────────
  const missingFields = domain.schema
    .filter((f) => f.required && f.extractable)
    .filter((f) => fields[f.key] == null || fields[f.key] === '')
    .map((f) => f.key);

  // ── Determine status ───────────────────────────────────────────────────────
  const confidence      = fields.confidence ?? 0;
  const lowConfidence   = confidence < REVIEW_THRESHOLD;
  const hasMissing      = missingFields.length > 0;

  const status = (lowConfidence || hasMissing || warnings.length > 0)
    ? STATUS.NEEDS_REVIEW
    : STATUS.PARSED;

  if (missingFields.length > 0 || warnings.length > 0) {
    logger.warn('Validation issues', { domain: domain.name, missingFields, warnings });
  }

  return { fields, status, warnings, missingFields };
}

module.exports = { validate };
