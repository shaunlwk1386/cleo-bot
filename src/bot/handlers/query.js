'use strict';

const { parseIntent, executeIntent } = require('../../query/engine');
const { getAllRecords }               = require('../../storage/sheets');
const { getDefaultDomain }           = require('../../domains/registry');
const logger                         = require('../../utils/logger');

/**
 * QUERY HANDLER
 *
 * Handles free-text messages that aren't slash commands.
 * Passes the text to the query engine, which uses Claude to parse the
 * intent and then executes it against the records in the sheet.
 */
async function handleQuery(ctx) {
  const text   = ctx.message.text;
  const domain = getDefaultDomain();

  logger.info('NL query received', { text });
  await ctx.reply('🔍 Looking that up...');

  try {
    const records = await getAllRecords(domain);
    const intent  = await parseIntent(text);

    logger.info('Intent parsed', { type: intent.type, params: intent.params });

    const result = executeIntent(intent, records, domain);
    await ctx.reply(result, { parse_mode: 'Markdown' });

  } catch (err) {
    logger.error('Query handler failed', { error: err.message });
    await ctx.reply(
      `❌ Could not process that query.\n\n_${err.message}_\n\nTry /help for available commands.`,
      { parse_mode: 'Markdown' }
    );
  }
}

module.exports = { handleQuery };
