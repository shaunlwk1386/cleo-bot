'use strict';

const { downloadTelegramFile }          = require('../../ingestion/downloader');
const { startProcessing, handleRetake } = require('../pipeline');
const { getState, setState, enqueue, isIdle, startBatch, incrementBatchTotal } = require('../session');
const { getDefaultDomain }              = require('../../domains/registry');
const logger                            = require('../../utils/logger');

/**
 * PHOTO HANDLER
 *
 * Routes each incoming photo based on session state.
 *
 * The state is set to PROCESSING immediately on receipt (before any async work)
 * so that a second photo arriving a split-second later is correctly queued
 * rather than starting a parallel pipeline.
 *
 *   IDLE              → claim state, startBatch, startProcessing
 *   AWAITING_RETAKE   → handleRetake (replace the failed attempt)
 *   anything else     → enqueue, notify user
 */
async function handlePhoto(ctx) {
  const message     = ctx.message;
  const tgMessageId = message.message_id;
  const userId      = ctx.from.id;
  const domain      = getDefaultDomain();

  const photos   = message.photo;
  const best     = photos[photos.length - 1];
  const tgFileId = best.file_id;

  logger.info('Photo received', { tgFileId, tgMessageId, userId });

  let buffer, mimeType;
  try {
    ({ buffer, mimeType } = await downloadTelegramFile(tgFileId));
  } catch (err) {
    logger.error('Failed to download photo', { error: err.message });
    await ctx.reply('Could not download your screenshot. Please try again.');
    return;
  }

  const state = getState(userId);

  if (state === 'AWAITING_RETAKE') {
    await handleRetake(ctx, buffer, mimeType, tgFileId, tgMessageId, domain);
    return;
  }

  if (isIdle(userId)) {
    // Claim the state immediately — prevents a second photo from also
    // seeing IDLE and starting a parallel pipeline
    setState(userId, 'PROCESSING');
    startBatch(userId);
    await startProcessing(ctx, buffer, mimeType, tgFileId, tgMessageId, domain);
    return;
  }

  // Already working on something — queue this one
  enqueue(userId, { buffer, mimeType, tgFileId, tgMessageId });
  incrementBatchTotal(userId);
  logger.info('Photo queued', { tgFileId, userId, state });
  await ctx.reply(`Got it. Queued — I'll get to it after the current one.`);
}

module.exports = { handlePhoto };
