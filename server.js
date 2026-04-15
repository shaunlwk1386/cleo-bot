'use strict';

require('dotenv').config();

const logger = require('./src/utils/logger');

async function main() {
  const { createBot } = require('./src/bot/index');

  const {
    handleStart,
    handleHelp,
    handleTotal,
    handleLast,
    handlePending,
    handleMonth,
    handleId,
    handlePlatform,
  } = require('./src/bot/handlers/commands');

  const { handleQuery } = require('./src/bot/handlers/query');

  const bot = createBot();

  // ── Slash commands ──────────────────────────────────────────────────────────
  bot.command('start',    handleStart);
  bot.command('help',     handleHelp);
  bot.command('total',    handleTotal);
  bot.command('last',     handleLast);
  bot.command('pending',  handlePending);
  bot.command('month',    handleMonth);
  bot.command('id',       handleId);
  bot.command('platform', handlePlatform);

  // ── Free-text → NL query engine ────────────────────────────────────────────
  bot.on('text', async (ctx) => {
    if (!ctx.message.text.startsWith('/')) {
      return handleQuery(ctx);
    }
  });

  // ── Launch: polling or webhook ─────────────────────────────────────────────
  const POLLING = process.env.POLLING === 'true';

  if (POLLING) {
    logger.info('Starting Cleo in polling mode...');
    await bot.launch();
    logger.info('Cleo is running.');

    process.once('SIGINT',  () => bot.stop('SIGINT'));
    process.once('SIGTERM', () => bot.stop('SIGTERM'));

  } else {
    const express = require('express');
    const app     = express();
    app.use(express.json());

    const WEBHOOK_URL  = process.env.WEBHOOK_URL;
    const WEBHOOK_PORT = parseInt(process.env.WEBHOOK_PORT || '3000', 10);

    if (!WEBHOOK_URL) throw new Error('WEBHOOK_URL must be set when POLLING=false.');

    const path = `/webhook/${process.env.TELEGRAM_BOT_TOKEN}`;
    app.use(path, (req, res) => bot.handleUpdate(req.body, res));
    app.get('/health', (_req, res) => res.json({ status: 'ok', bot: 'cleo' }));

    app.listen(WEBHOOK_PORT, () => {
      logger.info(`Cleo webhook server listening on port ${WEBHOOK_PORT}`);
    });

    await bot.telegram.setWebhook(`${WEBHOOK_URL}${path}`);
    logger.info(`Webhook registered: ${WEBHOOK_URL}${path}`);
  }
}

main().catch((err) => {
  logger.error('Fatal startup error', { error: err.message });
  process.exit(1);
});
