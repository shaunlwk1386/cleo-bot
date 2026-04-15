'use strict';

const { formatAmount }      = require('../utils/currency');
const { formatDateDisplay } = require('../utils/date');

/**
 * FORMATTERS
 *
 * All Telegram message formatting and Cleo's personality live here.
 *
 * Response variation:
 *   pick() selects randomly from a phrase bank and avoids repeating the last choice.
 *   Categories: success, incomplete, high_fare, very_high_fare, duplicate.
 *   To add new lines: append to the relevant array below.
 */

// ── Response banks ─────────────────────────────────────────────────────────────

const BANKS = {
  success: [
    'Logged.',
    "Got it. This one's clean.",
    'Captured.',
    'Noted.',
    'All accounted for.',
    'Done. One less thing.',
    "Logged. Try not to lose this one.",
  ],
  incomplete: [
    "Logged, but this one has gaps.",
    "Got it — incomplete.",
    "Saved. You'll want to review this.",
    "Logged. Could be cleaner.",
    "Captured. Some details are missing.",
    "Logged it anyway. Fix it later.",
  ],
  high_fare: [
    "Logged. That wasn't exactly cheap.",
    "Got it. Hope the ride was worth it.",
    "Captured. Not the most budget-friendly option.",
    "Logged. At least you're claiming it back.",
    "Done. That one stung a little.",
  ],
  very_high_fare: [
    "Logged. Made of money, huh?",
    "Captured. Someone's living large.",
    "Got it. That's a lot for a ride.",
    "Logged. Bold choice.",
    "Noted. Finance is going to love this one.",
    "Captured. Fancy.",
  ],
  duplicate: [
    "Already have this one.",
    "Seen this before. Not logging it again.",
    "Duplicate. Moving on.",
    "This one's already in the system.",
    "Already logged. Nothing to do here.",
  ],
};

// Track last pick per bank to avoid immediate repeats
const _lastPick = {};

function pick(bank) {
  const pool = BANKS[bank] || BANKS.success;
  if (pool.length === 1) return pool[0];

  let idx;
  do {
    idx = Math.floor(Math.random() * pool.length);
  } while (idx === _lastPick[bank]);

  _lastPick[bank] = idx;
  return pool[idx];
}

// ── Ingestion confirmation ─────────────────────────────────────────────────────

/**
 * Sent after a screenshot is logged.
 * Format:
 *   [witty comment]
 *
 *   Platform: Grab
 *   Date: 14 Apr 2026
 *   Booking Ref: GRB-XXXXXX
 *   Route: Orchard Rd → Marina Bay
 *   Amount: SGD 18.40
 *   Remarks: client dinner (if set)
 *
 *   [View screenshot] (if available)
 *
 *   April so far: SGD 112.80 · 7 trips
 */
function formatConfirmation({ domain, fields, driveFileUrl, monthlySummary }) {
  // Pick tone based on fare tier
  let bankKey = 'success';
  if (fields.fare_tier === 'very_high') bankKey = 'very_high_fare';
  else if (fields.fare_tier === 'high')  bankKey = 'high_fare';

  let msg = `${pick(bankKey)}\n\n`;

  // ── Core fields ─────────────────────────────────────────────────────────
  if (fields.platform)   msg += `Platform: ${fields.platform}\n`;
  if (fields.trip_date)  msg += `Date: ${formatDateDisplay(fields.trip_date)}\n`;
  if (fields.booking_ref) msg += `Booking Ref: ${fields.booking_ref}\n`;

  if (fields.pickup || fields.dropoff) {
    msg += `Route: ${fields.pickup || '—'} → ${fields.dropoff || '—'}\n`;
  }

  if (fields.amount != null) {
    msg += `Amount: ${formatAmount(fields.amount, fields.currency)}\n`;
  }

  if (fields.remarks) msg += `Remarks: ${fields.remarks}\n`;

  // ── Drive link ──────────────────────────────────────────────────────────
  if (driveFileUrl) {
    msg += `\n[View screenshot](${driveFileUrl})`;
  }

  // ── Monthly running total ───────────────────────────────────────────────
  if (monthlySummary && monthlySummary.count > 0) {
    const { total, currency, count } = monthlySummary;
    msg += `\n\n${currentMonthShort()} so far: ${formatAmount(total, currency)} · ${count} ${count === 1 ? domain.summaryLabel : domain.summaryLabel + 's'}`;
  }

  return msg;
}

// ── Record lists ───────────────────────────────────────────────────────────────

function formatRecordList(records, title = 'Records') {
  if (!records || records.length === 0) {
    return `*${esc(title)}*\n\n_Nothing here._`;
  }

  let msg = `*${esc(title)}* (${records.length})\n\n`;

  for (const r of records.slice(0, 20)) {
    const amount  = r.amount ? formatAmount(r.amount, r.currency) : '?';
    const date    = r.trip_date ? formatDateDisplay(r.trip_date) : '?';
    const vendor  = r.platform || r.vendor || '?';
    const flag    = r.status === 'needs_review' ? ' ⚠️' : r.status === 'duplicate' ? ' 🔁' : '';
    msg += `• \`${r.booking_ref}\` — ${vendor} | ${date} | ${amount}${flag}\n`;
  }

  if (records.length > 20) {
    msg += `\n_...and ${records.length - 20} more._`;
  }

  return msg;
}

// ── Summary blocks ─────────────────────────────────────────────────────────────

function formatSummary({ count, total, currency, records, label }) {
  if (count === 0) {
    return `*${esc(label || 'Summary')}*\n\n_No records found._`;
  }

  let msg = `*${esc(label || 'Summary')}*\n\n`;
  msg += `Total: *${formatAmount(total, currency)}*\n`;
  msg += `Trips: ${count}\n`;

  // By platform
  const byPlatform = {};
  for (const r of (records || [])) {
    const p = r.platform || r.vendor;
    if (p) byPlatform[p] = (byPlatform[p] || 0) + (parseFloat(r.amount) || 0);
  }

  if (Object.keys(byPlatform).length > 0) {
    msg += `\nBy platform:\n`;
    for (const [p, t] of Object.entries(byPlatform).sort((a, b) => b[1] - a[1])) {
      msg += `  ${p}: ${formatAmount(t, currency)}\n`;
    }
  }

  const needsReview = records?.filter((r) => r.status === 'needs_review').length || 0;
  if (needsReview > 0) {
    msg += `\n⚠️ ${needsReview} need review — /pending`;
  }

  return msg;
}

// Alias kept for backward compatibility with query engine
function formatMonthSummary({ count, total, currency, records }, label) {
  return formatSummary({ count, total, currency, records, label });
}

// ── Single record detail ───────────────────────────────────────────────────────

function formatRecordDetail(record) {
  let msg = `*Record detail*\n\n`;

  msg += `Ref No: \`${record.claim_id}\`\n`;
  msg += `Status: ${record.status || '?'}\n`;

  if (record.platform) msg += `Platform: ${record.platform}\n`;

  if (record.trip_date) msg += `Date: ${formatDateDisplay(record.trip_date)}\n`;

  const pt = record.pickup_time || '—';
  const dt = record.dropoff_time || '—';
  if (record.pickup_time || record.dropoff_time) msg += `Time: ${pt} → ${dt}\n`;

  if (record.pickup || record.dropoff) {
    msg += `Route: ${record.pickup || '—'} → ${record.dropoff || '—'}\n`;
  }

  if (record.amount)      msg += `Amount: ${formatAmount(record.amount, record.currency)}\n`;
  if (record.booking_ref) msg += `Booking Ref: ${record.booking_ref}\n`;
  if (record.remarks)     msg += `Remarks: ${record.remarks}\n`;

  if (record.missing_fields && record.missing_fields.trim()) {
    msg += `\nMissing: ${record.missing_fields}\n`;
  }

  if (record.upload_date) msg += `\nLogged: ${record.upload_date}`;

  if (record.drive_file_url) {
    msg += `\n[Screenshot](${record.drive_file_url})`;
  }

  const conf = record.parser_confidence
    ? `${Math.round(parseFloat(record.parser_confidence) * 100)}%`
    : 'N/A';
  msg += `\nParser confidence: ${conf}`;

  return msg;
}

// ── Date range summary ─────────────────────────────────────────────────────────

function formatRangeSummary({ start, end, count, total, currency, records, domain }) {
  const startLabel = formatDateDisplay(start);
  const endLabel   = formatDateDisplay(end);
  const isSameDay  = start === end;

  const heading = isSameDay
    ? `*${esc(startLabel)}*`
    : `*${esc(startLabel)} – ${esc(endLabel)}*`;

  if (count === 0) {
    return `${heading}\n\n_No records in this range._`;
  }

  let msg = `${heading}\n\n`;
  msg += `Total: *${formatAmount(total, currency)}*\n`;
  msg += `${count} ${count === 1 ? domain.summaryLabel : domain.summaryLabel + 's'}\n`;

  // Platform breakdown
  const byPlatform = {};
  for (const r of records) {
    const p = r.platform || r.vendor || 'Unknown';
    byPlatform[p] = (byPlatform[p] || 0) + (parseFloat(r.amount) || 0);
  }

  if (Object.keys(byPlatform).length > 0) {
    msg += `\nBy platform:\n`;
    for (const [p, t] of Object.entries(byPlatform).sort((a, b) => b[1] - a[1])) {
      msg += `  ${p}: ${formatAmount(t, currency)}\n`;
    }
  }

  const needsReview = records.filter((r) => r.status === 'needs_review').length;
  if (needsReview > 0) {
    msg += `\n⚠️ ${needsReview} need review — /pending`;
  }

  return msg;
}

// ── Duplicate notice ───────────────────────────────────────────────────────────

function formatDuplicateNotice(matchedId, reason) {
  return `${pick('duplicate')}\n\nMatches \`${matchedId}\`.\n_${reason}_`;
}

// ── Helpers ────────────────────────────────────────────────────────────────────

// Maps internal field keys to readable names for the Missing: line
function friendlyFieldName(key) {
  const map = {
    trip_date:    'date',
    pickup_time:  'pickup time',
    dropoff_time: 'dropoff time',
    amount:       'amount',
    platform:     'platform',
    pickup:       'pickup location',
    dropoff:      'dropoff location',
    booking_ref:  'booking reference',
  };
  return map[key] || key.replace(/_/g, ' ');
}

// Short month label for the running total line, e.g. "April"
function currentMonthShort() {
  return new Date().toLocaleString('en-SG', { month: 'long' });
}

// Escape Telegram Markdown v1 special characters
function esc(text) {
  if (!text) return '';
  return String(text).replace(/[_*`[]/g, '\\$&');
}

function statusIcon(status) {
  const icons = { needs_review: '⚠️', duplicate: '🔁', approved: '✓', rejected: '✗' };
  return icons[status] || '';
}

module.exports = {
  formatConfirmation,
  formatRecordList,
  formatMonthSummary,
  formatSummary,
  formatRangeSummary,
  formatRecordDetail,
  formatDuplicateNotice,
  formatDateDisplay,
  formatAmount,
  esc,
};
