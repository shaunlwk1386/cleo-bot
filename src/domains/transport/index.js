'use strict';

const SCHEMA = require('./schema');

/**
 * TRANSPORT DOMAIN
 *
 * Everything transport-specific lives here:
 * extraction prompt, platform list, validation rules, duplicate fingerprint.
 *
 * To add a new domain, copy this file and register it in src/domains/registry.js.
 */

// ── Known platforms ────────────────────────────────────────────────────────────
// Used for normalization and validation.
// Keys are lowercase aliases, values are the canonical display name.
const PLATFORM_MAP = {
  'grab':           'Grab',
  'grabcar':        'Grab',
  'grab car':       'Grab',
  'gojek':          'Gojek',
  'go-jek':         'Gojek',
  'go jek':         'Gojek',
  'gocar':          'Gojek',
  'tada':           'Tada',
  'zig':            'Zig',
  'cdg zig':        'Zig',
  'comfortdelgro':  'ComfortDelGro',
  'comfort delgro': 'ComfortDelGro',
  'cdg':            'ComfortDelGro',
  'ryde':           'Ryde',
  'uber':           'Uber',
};

// The primary platforms for Singapore context — used in the extraction prompt
const PRIMARY_PLATFORMS = ['Grab', 'Gojek', 'Tada', 'Zig'];

// ── Fare thresholds ────────────────────────────────────────────────────────────
const HIGH_FARE      = 35; // SGD — flag with subtle comment
const VERY_HIGH_FARE = 40; // SGD — flag with sarcastic comment

// ── Extraction prompt ──────────────────────────────────────────────────────────
const EXTRACTION_PROMPT = `You are a transport receipt extraction assistant based in Singapore.
Analyze this screenshot from a ride-hailing or taxi app.

Primary platforms to recognize: ${PRIMARY_PLATFORMS.join(', ')}.
Also recognize: ComfortDelGro, Ryde, Uber, and any other ride-hailing service.
Default currency: SGD unless clearly shown otherwise.

Extract the following fields and return ONLY valid JSON. No markdown, no explanation.

{
  "trip_date":    "YYYY-MM-DD or null",
  "amount":       number or null,
  "currency":     "ISO code e.g. SGD, MYR — default SGD if Singapore context",
  "platform":     "Grab | Gojek | Tada | Zig | ComfortDelGro | Ryde | Uber | <other> | null",
  "pickup":       "pickup address or landmark or null",
  "dropoff":      "dropoff address or landmark or null",
  "booking_ref":  "booking or receipt reference number from the app, or null",
  "confidence":   0.0 to 1.0,
  "field_confidence": {
    "trip_date": 0.0 to 1.0,
    "amount": 0.0 to 1.0,
    "currency": 0.0 to 1.0,
    "platform": 0.0 to 1.0,
    "pickup": 0.0 to 1.0,
    "dropoff": 0.0 to 1.0,
    "booking_ref": 0.0 to 1.0
  }
}

Rules:
- Return null for any field not clearly visible. Do not guess.
- amount must be numeric only (no symbols).
- booking_ref is the reference code shown on the receipt (e.g. GRB-XXXXXXX), not an internal ID.
- Be conservative with confidence scores. High confidence only if the value is unambiguous.
- Return only the JSON object. Do not wrap in code blocks.`;

// ── Domain-specific validation ─────────────────────────────────────────────────
// Runs after the generic validator. Mutates fields for fare flags.
// Returns array of warning strings.
function validate(fields) {
  const warnings = [];

  // Normalize platform name to canonical form
  if (fields.platform) {
    const normalized = PLATFORM_MAP[fields.platform.toLowerCase().trim()];
    if (normalized) fields.platform = normalized;
  }

  // High fare detection
  const amount = parseFloat(fields.amount);
  if (!isNaN(amount)) {
    if (amount > VERY_HIGH_FARE) {
      fields.is_high_fare = true;
      fields.fare_tier    = 'very_high';
    } else if (amount > HIGH_FARE) {
      fields.is_high_fare = true;
      fields.fare_tier    = 'high';
    }
  }

  return warnings;
}

// ── Duplicate fingerprint ──────────────────────────────────────────────────────
// booking_ref is the strongest signal — use it if present.
// Fall back to platform + date + amount.
function fingerprint(fields) {
  if (fields.booking_ref && String(fields.booking_ref).trim()) {
    return `ref:${String(fields.booking_ref).trim().toLowerCase()}`;
  }

  const platform = (fields.platform || '').toLowerCase();
  const date     = fields.trip_date || '';
  const amount   = fields.amount != null ? parseFloat(fields.amount).toFixed(2) : '';

  if (!platform && !date && !amount) return null;
  return `${platform}|${date}|${amount}`;
}

module.exports = {
  name:             'transport',
  label:            'Transport Claim',
  schema:           SCHEMA,
  extractionPrompt: EXTRACTION_PROMPT,
  validate,
  fingerprint,
  platformMap:      PLATFORM_MAP,
  driveFolder:      'Transport Claims',
  summaryLabel:     'trip',
};
