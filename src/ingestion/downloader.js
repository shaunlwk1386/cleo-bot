'use strict';

const axios = require('axios');
const logger = require('../utils/logger');

const TG_API = `https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}`;

/**
 * Downloads a file from Telegram and returns it as a Buffer.
 *
 * Telegram's photo messages include multiple sizes — the caller should
 * pass the file_id of the largest size for best extraction results.
 *
 * @param {string} fileId — Telegram file_id
 * @returns {Promise<{ buffer: Buffer, mimeType: string }>}
 */
async function downloadTelegramFile(fileId) {
  // Step 1: Ask Telegram for the file path
  const metaRes = await axios.get(`${TG_API}/getFile`, { params: { file_id: fileId } });

  if (!metaRes.data.ok) {
    throw new Error(`Telegram getFile failed: ${JSON.stringify(metaRes.data)}`);
  }

  const filePath = metaRes.data.result.file_path;
  const mimeType = mimeFromPath(filePath);

  logger.debug('Telegram file path resolved', { fileId, filePath, mimeType });

  // Step 2: Download the actual bytes
  const fileRes = await axios.get(
    `https://api.telegram.org/file/bot${process.env.TELEGRAM_BOT_TOKEN}/${filePath}`,
    { responseType: 'arraybuffer' }
  );

  const buffer = Buffer.from(fileRes.data);
  logger.debug('File downloaded', { fileId, bytes: buffer.length });

  return { buffer, mimeType };
}

// Infer MIME type from the file extension in the Telegram path
function mimeFromPath(filePath) {
  if (!filePath) return 'image/jpeg';
  const ext = filePath.split('.').pop().toLowerCase();
  const map = {
    jpg:  'image/jpeg',
    jpeg: 'image/jpeg',
    png:  'image/png',
    webp: 'image/webp',
  };
  return map[ext] || 'image/jpeg';
}

module.exports = { downloadTelegramFile };
