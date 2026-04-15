'use strict';

const { google } = require('googleapis');
const { Readable } = require('stream');
const dayjs = require('dayjs');
const logger = require('../utils/logger');

const ROOT_FOLDER_ID = process.env.GOOGLE_DRIVE_FOLDER_ID;

// Cached client
let _client = null;

async function getClient() {
  if (_client) return _client;
  const auth = new google.auth.GoogleAuth({
    keyFile: process.env.GOOGLE_SERVICE_ACCOUNT_PATH || './credentials/service-account.json',
    scopes: ['https://www.googleapis.com/auth/drive'],
  });
  _client = google.drive({ version: 'v3', auth });
  return _client;
}

// ── Upload ─────────────────────────────────────────────────────────────────────

/**
 * Uploads a screenshot to Google Drive and returns the file ID and URL.
 *
 * Folder structure:
 *   Root / <domain folder> / <YYYY> / <MM-MonthName> / <DD> / <filename>
 *
 * Filename format:
 *   <tripDate>_<platform>_<currency><amount>_<bookingRef>.<ext>
 *   e.g. 2026-04-14_Grab_SGD18.40_GRB123456.jpg
 *
 * @param {Object} params
 * @param {Buffer} params.buffer
 * @param {string} params.mimeType
 * @param {string} params.bookingRef   - Booking reference from the app
 * @param {string} params.platform     - Platform name (e.g. Grab)
 * @param {string} params.tripDate     - YYYY-MM-DD
 * @param {number} params.amount       - Fare amount
 * @param {string} params.currency     - ISO currency code (e.g. SGD)
 * @param {Object} params.domain       - Active domain object
 * @returns {Promise<{ fileId: string, fileUrl: string }>}
 */
async function uploadScreenshot({ buffer, mimeType, bookingRef, platform, tripDate, amount, currency, domain }) {
  const drive = await getClient();

  // ── Build folder path ───────────────────────────────────────────────────────
  const date  = tripDate ? dayjs(tripDate) : dayjs();
  const year  = date.format('YYYY');
  const month = date.format('MM-MMMM');   // e.g. "04-April"
  const day   = date.format('DD');        // e.g. "14"

  const domainFolderId = await ensureFolder(drive, domain.driveFolder, ROOT_FOLDER_ID);
  const yearFolderId   = await ensureFolder(drive, year, domainFolderId);
  const monthFolderId  = await ensureFolder(drive, month, yearFolderId);
  const dayFolderId    = await ensureFolder(drive, day, monthFolderId);

  // ── Build filename ──────────────────────────────────────────────────────────
  const ext          = mimeType === 'image/png' ? 'png' : 'jpg';
  const safeDate     = tripDate || dayjs().format('YYYY-MM-DD');
  const safePlatform = (platform || 'Unknown').replace(/[^a-zA-Z0-9]/g, '');
  const safeAmount   = amount != null ? `${(currency || 'SGD')}${parseFloat(amount).toFixed(2)}` : '';
  const safeRef      = (bookingRef || 'NoRef').replace(/[^a-zA-Z0-9\-]/g, '');

  const parts = [safeDate, safePlatform, safeAmount, safeRef].filter(Boolean);
  const filename = `${parts.join('_')}.${ext}`;

  // ── Upload ──────────────────────────────────────────────────────────────────
  const stream = Readable.from(buffer);

  const uploaded = await drive.files.create({
    requestBody: {
      name: filename,
      parents: [dayFolderId],
    },
    media: {
      mimeType,
      body: stream,
    },
    fields: 'id, webViewLink',
  });

  const fileId  = uploaded.data.id;
  const fileUrl = uploaded.data.webViewLink;

  // Make the file viewable by anyone with the link
  await drive.permissions.create({
    fileId,
    requestBody: { role: 'reader', type: 'anyone' },
  });

  logger.info('Screenshot uploaded to Drive', { filename, fileId });
  return { fileId, fileUrl };
}

// ── Internal helpers ───────────────────────────────────────────────────────────

/**
 * Finds or creates a folder with the given name inside a parent folder.
 * Reuses the existing folder if it already exists — safe to call every time.
 */
async function ensureFolder(drive, name, parentId) {
  const query = [
    `name = '${name}'`,
    `'${parentId}' in parents`,
    `mimeType = 'application/vnd.google-apps.folder'`,
    `trashed = false`,
  ].join(' and ');

  const resp = await drive.files.list({
    q: query,
    fields: 'files(id, name)',
    pageSize: 1,
  });

  if (resp.data.files?.length > 0) {
    return resp.data.files[0].id;
  }

  // Folder doesn't exist — create it
  const created = await drive.files.create({
    requestBody: {
      name,
      mimeType: 'application/vnd.google-apps.folder',
      parents: [parentId],
    },
    fields: 'id',
  });

  logger.info('Drive folder created', { name, parentId, folderId: created.data.id });
  return created.data.id;
}

module.exports = { uploadScreenshot };
