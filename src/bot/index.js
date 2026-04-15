'use strict';

const { Telegraf }    = require('telegraf');
const { handlePhoto } = require('./handlers/photo');
const { handleText }  = require('./handlers/text');
const {
  handleStart, handleHelp, handleTotal,
  handleLast, handlePending, handleMonth,
  handleId, handlePlatform,
} = require('./handlers/commands');
const { handleRange, handleCalendarCallback } = require('./handlers/range');
const { handleQaCallback }                    = require('./handlers/qa');
const { initSheet }   = require('../storage/sheets');
const { getDefaultDomain, listDomains } = require('../domains/registry');
const logger          = require('../utils/logger');

// Optional: restrict Cleo to specific Telegram user IDs
const ALLOWED_IDS = process.env.ALLOWED_USER_IDS
  ? process.env.ALLOWED_USER_IDS.split(',').map((id) => parseInt(id.trim(), 10)).filter(Boolean)
  : [];

/**
 * Creates and configures the Telegraf bot instance.
 */
function createBot() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN is not set.');

  const bot = new Telegraf(token);

  // ── Middleware: allowlist ─────────────────────────────────────────────────
  if (ALLOWED_IDS.length > 0) {
    bot.use(async (ctx, next) => {
      const uid = ctx.from?.id;
      if (!uid || !ALLOWED_IDS.includes(uid)) {
        logger.warn('Blocked unauthorized user', { userId: uid });
        return ctx.reply('⛔ Unauthorized.');
      }
      return next();
    });
  }

  // ── Middleware: request logging ───────────────────────────────────────────
  bot.use(async (ctx, next) => {
    logger.debug('Incoming update', {
      type:   ctx.updateType,
      from:   ctx.from?.id,
      text:   ctx.message?.text?.slice(0, 60),
    });
    return next();
  });

  // ── Initialize sheet tabs for all registered domains ──────────────────────
  for (const name of listDomains()) {
    const { getDomain } = require('../domains/registry');
    initSheet(getDomain(name)).catch((err) => {
      logger.error(`Sheet init failed for domain: ${name}`, { error: err.message });
    });
  }

  // ── Commands ──────────────────────────────────────────────────────────────
  bot.command('start',    handleStart);
  bot.command('help',     handleHelp);
  bot.command('total',    handleTotal);
  bot.command('last',     handleLast);
  bot.command('pending',  handlePending);
  bot.command('month',    handleMonth);
  bot.command('id',       handleId);
  bot.command('platform', handlePlatform);

  // ── QA button callbacks ───────────────────────────────────────────────────
  bot.action(/^qa\|/, handleQaCallback);

  // ── Range calendar callback ───────────────────────────────────────────────
  bot.action(/^cal\|/, handleCalendarCallback);

  // ── Persistent keyboard button: 📅 Range ─────────────────────────────────
  bot.hears('📅 Range', handleRange);

  // ── Photo handler — core ingestion ────────────────────────────────────────
  bot.on('photo', handlePhoto);

  // ── Text handler — state routing + natural language queries ──────────────
  bot.on('text', handleText);

  // ── Error handler ─────────────────────────────────────────────────────────
  bot.catch((err, ctx) => {
    logger.error('Unhandled bot error', {
      error:  err.message,
      update: ctx.updateType,
    });
  });

  return bot;
}

module.exports = { createBot };
