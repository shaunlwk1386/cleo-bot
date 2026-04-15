'use strict';

const { getState, getData, setData } = require('../session');
const { sendNextQuestion }           = require('./qa');
const { parseIntent, executeIntent } = require('../../query/engine');
const { getAllRecords }               = require('../../storage/sheets');
const { getDefaultDomain }           = require('../../domains/registry');
const logger                         = require('../../utils/logger');

/**
 * TEXT HANDLER
 *
 * Routes every non-command text message based on session state:
 *
 *   AWAITING_ANSWERS  → numbered answers for address confirmation + remarks
 *   AWAITING_RETAKE   → tell user we need a photo, not text
 *   IDLE              → natural language query engine
 */
async function handleText(ctx) {
  const userId = ctx.from.id;
  const state  = getState(userId);
  const domain = getDefaultDomain();

  logger.debug('Text received', { userId, state, text: ctx.message.text?.slice(0, 60) });

  switch (state) {
    case 'AWAITING_PICKUP_TEXT': {
      const session = getData(userId);
      session.fields.pickup = ctx.message.text.trim();
      session.qIndex = (session.qIndex ?? 0) + 1;
      setData(userId, session);
      await sendNextQuestion(ctx, domain);
      break;
    }

    case 'AWAITING_DROPOFF_TEXT': {
      const session = getData(userId);
      session.fields.dropoff = ctx.message.text.trim();
      session.qIndex = (session.qIndex ?? 0) + 1;
      setData(userId, session);
      await sendNextQuestion(ctx, domain);
      break;
    }

    case 'AWAITING_REMARKS': {
      const session = getData(userId);
      session.fields.remarks = ctx.message.text.trim();
      session.qIndex = (session.qIndex ?? 0) + 1;
      setData(userId, session);
      await sendNextQuestion(ctx, domain);
      break;
    }

    case 'AWAITING_PICKUP_CONFIRM':
    case 'AWAITING_DROPOFF_CONFIRM':
      await ctx.reply("Tap ✓ Confirm or ✗ Edit above.");
      break;

    case 'PROCESSING':
      await ctx.reply("Still working on your screenshot. Hold on.");
      break;

    case 'AWAITING_RETAKE':
      await ctx.reply("I need a screenshot, not text. Please send a clearer photo of the receipt.");
      break;

    default: {
      try {
        const query   = ctx.message.text.trim();
        const intent  = await parseIntent(query);
        const records = await getAllRecords(domain);
        const result  = executeIntent(intent, records, domain);
        await ctx.reply(result, { parse_mode: 'Markdown' });
      } catch (err) {
        logger.error('Query engine failed', { error: err.message });
        await ctx.reply("Didn't catch that. Try /help for available commands.");
      }
    }
  }
}

module.exports = { handleText };
