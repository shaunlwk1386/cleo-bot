'use strict';

const { google } = require('googleapis');
const { currentYearMonth, startOfMonth, endOfMonth } = require('../utils/date');
const logger = require('../utils/logger');

const SPREADSHEET_ID = process.env.GOOGLE_SHEETS_ID;

// ── Layout constants ───────────────────────────────────────────────────────────
// Headers start at B2, data starts at B3.
// Change these two values if you ever want to shift the table position.
const HEADER_ROW = 2;       // Row number of the header (1-indexed)
const START_COL  = 2;       // Column number of the first field — B (1-indexed)

// Cached client — service account tokens refresh automatically
let _client = null;

async function getClient() {
  if (_client) return _client;
  const auth = new google.auth.GoogleAuth({
    keyFile: process.env.GOOGLE_SERVICE_ACCOUNT_PATH || './credentials/service-account.json',
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
  _client = google.sheets({ version: 'v4', auth });
  return _client;
}

// ── Sheet initialization ───────────────────────────────────────────────────────

/**
 * Ensures a sheet tab exists for the given domain and has the correct header row.
 * Each domain gets its own tab. Safe to call on every startup.
 */
async function initSheet(domain) {
  const sheets  = await getClient();
  const tabName = sheetTabName(domain);
  const headers = buildHeaderRow(domain);

  // Create the tab if it doesn't exist
  const meta = await sheets.spreadsheets.get({ spreadsheetId: SPREADSHEET_ID });
  const existingTabs = meta.data.sheets.map((s) => s.properties.title);

  if (!existingTabs.includes(tabName)) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: { requests: [{ addSheet: { properties: { title: tabName } } }] },
    });
    logger.info(`Created sheet tab: ${tabName}`);
  }

  // Write header row at B2 if not already there
  const headerRange = `${tabName}!${colLetter(START_COL)}${HEADER_ROW}`;
  const check = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: headerRange,
  });

  const existing = check.data.values?.[0];
  if (!existing || existing[0] !== headers[0]) {
    await sheets.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range: headerRange,
      valueInputOption: 'RAW',
      requestBody: { values: [headers] },
    });
    logger.info(`Header row written at ${headerRange}`);
  }
}

// ── Reading records ────────────────────────────────────────────────────────────

/**
 * Returns all records for a domain as plain objects. Skips header rows.
 */
async function getAllRecords(domain) {
  const sheets  = await getClient();
  const tabName = sheetTabName(domain);

  // Data starts one row below the header, same starting column
  const dataStartRow = HEADER_ROW + 1;
  const range = `${tabName}!${colLetter(START_COL)}${dataStartRow}:Z`;

  const resp = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range,
  });

  const rows = resp.data.values || [];
  return rows.map((row) => parseRow(row, domain));
}

// ── Writing records ────────────────────────────────────────────────────────────

/**
 * Appends a new record to the sheet.
 */
async function appendRecord(record, domain) {
  const sheets  = await getClient();
  const tabName = sheetTabName(domain);
  const row     = buildRow(record, domain);

  // Append starting at the first data column (B)
  const appendRange = `${tabName}!${colLetter(START_COL)}:${colLetter(START_COL)}`;
  await sheets.spreadsheets.values.append({
    spreadsheetId: SPREADSHEET_ID,
    range: appendRange,
    valueInputOption: 'RAW',
    insertDataOption: 'INSERT_ROWS',
    requestBody: { values: [row] },
  });

  logger.info('Record appended', { bookingRef: record.booking_ref, domain: domain.name });
}

/**
 * Updates specific fields on an existing record identified by a key field/value pair.
 *
 * @param {string} keyField   - Field key to search by (e.g. 'tg_file_id')
 * @param {string} keyValue   - Value to match
 * @param {Object} updates    - { fieldKey: newValue, ... }
 * @param {Object} domain     - Active domain object
 */
async function updateRecord(keyField, keyValue, updates, domain) {
  const sheets     = await getClient();
  const tabName    = sheetTabName(domain);
  const fieldIndex = buildFieldIndex(domain);

  const keyColIndex = fieldIndex[keyField];
  if (keyColIndex === undefined) throw new Error(`Unknown key field: ${keyField}`);

  // Scan the key field column to find the matching row
  const keyCol = `${tabName}!${colLetter(START_COL + keyColIndex)}:${colLetter(START_COL + keyColIndex)}`;
  const colResp = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: keyCol,
  });

  const col = colResp.data.values || [];
  let rowNumber = null;
  for (let i = 0; i < col.length; i++) {
    if (col[i]?.[0] === keyValue) {
      rowNumber = i + 1; // convert to 1-indexed sheet row
      break;
    }
  }

  if (!rowNumber) {
    logger.warn(`updateRecord: no row found where ${keyField} = ${keyValue}`);
    return;
  }

  // Build a batchUpdate for each changed field
  const data = Object.entries(updates)
    .filter(([key]) => fieldIndex[key] !== undefined)
    .map(([key, value]) => ({
      range: `${tabName}!${colLetter(START_COL + fieldIndex[key])}${rowNumber}`,
      values: [[value != null ? String(value) : '']],
    }));

  if (data.length === 0) return;

  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: { valueInputOption: 'RAW', data },
  });

  logger.info('Record updated', { keyField, keyValue, updates });
}

// ── Aggregation helpers ────────────────────────────────────────────────────────

async function getCurrentMonthSummary(domain) {
  return getMonthSummary(currentYearMonth(), domain);
}

async function getMonthSummary(ym, domain) {
  const all     = await getAllRecords(domain);
  const start   = startOfMonth(ym);
  const end     = endOfMonth(ym);
  const inRange = all.filter((r) => r.trip_date >= start && r.trip_date <= end);
  const total   = inRange.reduce((sum, r) => sum + (parseFloat(r.amount) || 0), 0);
  const currency = inRange.find((r) => r.currency)?.currency || 'SGD';

  return {
    count: inRange.length,
    total: Math.round(total * 100) / 100,
    currency,
    records: inRange,
  };
}

// ── Internal helpers ───────────────────────────────────────────────────────────

function sheetTabName(domain) {
  return domain.name.charAt(0).toUpperCase() + domain.name.slice(1);
}

function buildHeaderRow(domain) {
  return domain.schema.map((f) => f.label);
}

function buildFieldIndex(domain) {
  const index = {};
  domain.schema.forEach((f, i) => { index[f.key] = i; });
  return index;
}

function buildRow(record, domain) {
  return domain.schema.map((f) => {
    const val = record[f.key];
    return val != null && val !== '' ? String(val) : '';
  });
}

function parseRow(rowValues, domain) {
  const record = {};
  domain.schema.forEach((f, i) => {
    record[f.key] = rowValues[i] || '';
  });
  return record;
}

// Convert 1-based column number to letter (1→A, 2→B, 28→AB, etc.)
function colLetter(n) {
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

module.exports = {
  initSheet,
  getAllRecords,
  appendRecord,
  updateRecord,
  getCurrentMonthSummary,
  getMonthSummary,
};
