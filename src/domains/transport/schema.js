'use strict';

/**
 * TRANSPORT DOMAIN — field schema
 *
 * Single source of truth for what Cleo captures from transport receipts.
 * Column order here determines column order in Google Sheets.
 *
 * Fields with required: true must be present — missing ones trigger a retake request.
 */
const SCHEMA = [
  // ── Status (user-managed, defaults to un-submitted) ───────────────────────
  { key: 'status',            label: 'Status',              type: 'string', required: false, source: 'system',    extractable: false },

  // ── Core trip fields (extracted from screenshot) ──────────────────────────
  { key: 'trip_date',         label: 'Trip Date',           type: 'date',   required: true,  source: 'extracted', extractable: true  },
  { key: 'booking_ref',       label: 'Booking Ref',         type: 'string', required: true,  source: 'extracted', extractable: true  },
  { key: 'platform',          label: 'Platform',            type: 'string', required: true,  source: 'extracted', extractable: true  },
  { key: 'amount',            label: 'Amount',              type: 'number', required: true,  source: 'extracted', extractable: true  },
  { key: 'currency',          label: 'Currency',            type: 'string', required: false, source: 'extracted', extractable: true  },
  { key: 'pickup',            label: 'Pickup Location',     type: 'string', required: true,  source: 'extracted', extractable: true  },
  { key: 'dropoff',           label: 'Dropoff Location',    type: 'string', required: true,  source: 'extracted', extractable: true  },
  { key: 'remarks',           label: 'Remarks',             type: 'string', required: false, source: 'user',      extractable: false },

  // ── System metadata ───────────────────────────────────────────────────────
  { key: 'upload_date',       label: 'Upload Date',         type: 'date',   required: false, source: 'system',    extractable: false },
  { key: 'upload_time',       label: 'Upload Time',         type: 'time',   required: false, source: 'system',    extractable: false },
  { key: 'drive_file_url',    label: 'Drive File URL',      type: 'string', required: false, source: 'system',    extractable: false },
  { key: 'parser_confidence', label: 'Parser Confidence',   type: 'number', required: false, source: 'system',    extractable: false },
  { key: 'raw_json',          label: 'Raw JSON',            type: 'json',   required: false, source: 'system',    extractable: false },
  { key: 'tg_file_id',        label: 'TG File ID',          type: 'string', required: false, source: 'system',    extractable: false },
  { key: 'domain',            label: 'Domain',              type: 'string', required: false, source: 'system',    extractable: false },
];

module.exports = SCHEMA;
