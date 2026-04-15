'use strict';

const dayjs = require('dayjs');
const utc             = require('dayjs/plugin/utc');
const timezone        = require('dayjs/plugin/timezone');
const customParseFormat = require('dayjs/plugin/customParseFormat');
const advancedFormat  = require('dayjs/plugin/advancedFormat');
const isoWeek         = require('dayjs/plugin/isoWeek');
const quarterOfYear   = require('dayjs/plugin/quarterOfYear');

dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.extend(customParseFormat);
dayjs.extend(advancedFormat);
dayjs.extend(isoWeek);
dayjs.extend(quarterOfYear);

const TZ = process.env.TIMEZONE || 'Asia/Singapore';

// Current time as ISO string
function nowIso() {
  return dayjs().tz(TZ).toISOString();
}

// Current time with a custom format
function nowFormatted(fmt = 'YYYY-MM-DD HH:mm:ss') {
  return dayjs().tz(TZ).format(fmt);
}

// Current year+month as YYYYMM
function currentYearMonth() {
  return dayjs().tz(TZ).format('YYYYMM');
}

// "April 2026"
function currentMonthLabel() {
  return dayjs().tz(TZ).format('MMMM YYYY');
}

// Reformat YYYY-MM-DD to display format: "14 Apr 2026"
function formatDateDisplay(dateStr) {
  if (!dateStr) return null;
  const d = dayjs(dateStr);
  return d.isValid() ? d.format('D MMM YYYY') : dateStr;
}

// Try to parse a messy date string into YYYY-MM-DD
function parseDate(raw) {
  if (!raw) return null;

  const formats = [
    'YYYY-MM-DD',
    'DD/MM/YYYY',
    'D/M/YYYY',
    'DD MMM YYYY',
    'D MMM YYYY',
    'MMMM D, YYYY',
    'MMM D, YYYY',
    'DD-MM-YYYY',
  ];

  for (const fmt of formats) {
    const d = dayjs(raw, fmt, true);
    if (d.isValid()) return d.format('YYYY-MM-DD');
  }

  const d = dayjs(raw);
  if (d.isValid()) return d.format('YYYY-MM-DD');
  return null;
}

// ── Month helpers ──────────────────────────────────────────────────────────────

function startOfMonth(ym) {
  return dayjs(ym, 'YYYYMM').startOf('month').format('YYYY-MM-DD');
}

function endOfMonth(ym) {
  return dayjs(ym, 'YYYYMM').endOf('month').format('YYYY-MM-DD');
}

// ── Week helpers (ISO week — Monday to Sunday) ─────────────────────────────────

// Start of ISO week containing the given date
function startOfWeek(dateStr) {
  return dayjs(dateStr).startOf('isoWeek').format('YYYY-MM-DD');
}

// End of ISO week containing the given date
function endOfWeek(dateStr) {
  return dayjs(dateStr).endOf('isoWeek').format('YYYY-MM-DD');
}

// ── Quarter helpers ────────────────────────────────────────────────────────────

// { year, quarter } for the current date
function currentQuarter() {
  const now = dayjs().tz(TZ);
  return {
    year:    now.year(),
    quarter: now.quarter(),
  };
}

// First day of a quarter: startOfQuarter(2026, 2) → "2026-04-01"
function startOfQuarter(year, quarter) {
  return dayjs().year(year).quarter(quarter).startOf('quarter').format('YYYY-MM-DD');
}

// Last day of a quarter: endOfQuarter(2026, 2) → "2026-06-30"
function endOfQuarter(year, quarter) {
  return dayjs().year(year).quarter(quarter).endOf('quarter').format('YYYY-MM-DD');
}

// Parse "Q2 2026" or "2026 Q2" into { year, quarter }
function parseQuarter(raw) {
  if (!raw) return null;
  const match = String(raw).match(/Q(\d)[^\d]*(\d{4})|(\d{4})[^\d]*Q(\d)/i);
  if (!match) return null;
  const q    = parseInt(match[1] || match[4]);
  const year = parseInt(match[2] || match[3]);
  if (q < 1 || q > 4 || isNaN(year)) return null;
  return { year, quarter: q };
}

module.exports = {
  nowIso,
  nowFormatted,
  currentYearMonth,
  currentMonthLabel,
  formatDateDisplay,
  parseDate,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  currentQuarter,
  startOfQuarter,
  endOfQuarter,
  parseQuarter,
};
