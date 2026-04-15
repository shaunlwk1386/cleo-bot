'use strict';

const { Markup } = require('telegraf');
const { getAllRecords, getCurrentMonthSummary, getMonthSummary } = require('../../storage/sheets');
const { formatRecordList, formatMonthSummary, formatRecordDetail } = require('../../query/formatters');
const { getDefaultDomain } = require('../../domains/registry');
const { STATUS } = require('../../config/status');
const { currentMonthLabel, startOfMonth, endOfMonth } = require('../../utils/date');
const logger = require('../../utils/logger');

// Persistent keyboard shown after /start
const MAIN_KEYBOARD = Markup.keyboard([
  ['/total', '/last'],
  ['/pending', '/help'],
  ['📅 Range'],
]).resize().persistent();

/**
 * COMMAND HANDLERS
 *
 * Each function maps to one Telegram slash command.
 * All commands default to the transport domain for now.
 *
 * To add a new command:
 *   1. Write a handler function here
 *   2. Register it in src/bot/index.js with bot.command('name', handler)
 */

// ── /start ────────────────────────────────────────────────────────────────────

async function handleStart(ctx) {
  await ctx.reply(
    `My name is Cleo and I manage expense claims for you.\n\n` +
    `Send me a transport receipt screenshot and I'll handle the rest.\n\n` +
    `Or just ask: _"summary for this week"_, _"all Grab rides"_, _"claims above SGD 20"_`,
    { parse_mode: 'Markdown', ...MAIN_KEYBOARD }
  );
}

// ── /help ─────────────────────────────────────────────────────────────────────

async function handleHelp(ctx) {
  await ctx.reply(
    `*Cleo — Commands*\n\n` +
    `*Ingestion*\n` +
    `• Send any receipt screenshot → auto-logged\n\n` +
    `*Quick commands*\n` +
    `/total — Current month total and count\n` +
    `/last [n] — Last 5 (or n) records\n` +
    `/pending — Records marked as needs\\_review\n\n` +
    `*Filtered queries*\n` +
    `/month 2026\\-04 — Summary for a specific month\n` +
    `/platform grab — All records from a platform\n` +
    `/id TRP\\-202604\\-0001 — Full detail for one record\n\n` +
    `*Natural language*\n` +
    `Just type your question — no command needed:\n` +
    `• "Total for April"\n` +
    `• "All Gojek rides"\n` +
    `• "Last 10 claims"\n` +
    `• "Claims above SGD 25"\n` +
    `• "Missing pickup location"`,
    { parse_mode: 'Markdown' }
  );
}

// ── /total ────────────────────────────────────────────────────────────────────

async function handleTotal(ctx) {
  try {
    const domain  = getDefaultDomain();
    const summary = await getCurrentMonthSummary(domain);
    const label   = currentMonthLabel();
    await ctx.reply(formatMonthSummary(summary, label), { parse_mode: 'Markdown' });
  } catch (err) {
    logger.error('/total failed', { error: err.message });
    await ctx.reply('❌ Could not fetch totals. Please try again.');
  }
}

// ── /last [n] ─────────────────────────────────────────────────────────────────

async function handleLast(ctx) {
  try {
    const domain = getDefaultDomain();
    const args   = ctx.message.text.trim().split(/\s+/);
    const n      = Math.min(parseInt(args[1]) || 5, 20);
    const all    = await getAllRecords(domain);
    const last   = all.filter((r) => r.booking_ref).slice(-n).reverse();
    await ctx.reply(formatRecordList(last, `Last ${n} records`), { parse_mode: 'Markdown' });
  } catch (err) {
    logger.error('/last failed', { error: err.message });
    await ctx.reply('❌ Could not fetch recent records.');
  }
}

// ── /pending ──────────────────────────────────────────────────────────────────

async function handlePending(ctx) {
  try {
    const domain  = getDefaultDomain();
    const all     = await getAllRecords(domain);
    const pending = all.filter((r) => r.status === STATUS.NEEDS_REVIEW);
    await ctx.reply(formatRecordList(pending, 'Needs review'), { parse_mode: 'Markdown' });
  } catch (err) {
    logger.error('/pending failed', { error: err.message });
    await ctx.reply('❌ Could not fetch pending records.');
  }
}

// ── /month YYYY-MM ────────────────────────────────────────────────────────────

async function handleMonth(ctx) {
  try {
    const args     = ctx.message.text.trim().split(/\s+/);
    const monthArg = args[1];

    if (!monthArg || !/^\d{4}-\d{2}$/.test(monthArg)) {
      return ctx.reply('Usage: /month YYYY-MM\nExample: /month 2026-04');
    }

    const domain  = getDefaultDomain();
    const ym      = monthArg.replace('-', '');
    const summary = await getMonthSummary(ym, domain);
    await ctx.reply(formatMonthSummary(summary, monthArg), { parse_mode: 'Markdown' });
  } catch (err) {
    logger.error('/month failed', { error: err.message });
    await ctx.reply('❌ Could not fetch month summary.');
  }
}

// ── /id <claimId> ─────────────────────────────────────────────────────────────

async function handleId(ctx) {
  try {
    const args    = ctx.message.text.trim().split(/\s+/);
    const idArg   = args[1];

    if (!idArg) {
      return ctx.reply('Usage: /id <claim-id>\nExample: /id TRP-202604-0001');
    }

    const domain = getDefaultDomain();
    const all    = await getAllRecords(domain);
    const record = all.find((r) => r.claim_id?.toUpperCase() === idArg.toUpperCase());

    if (!record) {
      return ctx.reply(`❌ No record found for \`${idArg}\`.`, { parse_mode: 'Markdown' });
    }

    await ctx.reply(formatRecordDetail(record), { parse_mode: 'Markdown' });
  } catch (err) {
    logger.error('/id failed', { error: err.message });
    await ctx.reply('❌ Could not fetch record detail.');
  }
}

// ── /platform <name> ──────────────────────────────────────────────────────────

async function handlePlatform(ctx) {
  try {
    const args       = ctx.message.text.trim().split(/\s+/);
    const platformArg = args.slice(1).join(' ').toLowerCase();

    if (!platformArg) {
      return ctx.reply('Usage: /platform <name>\nExample: /platform grab');
    }

    const domain   = getDefaultDomain();
    const all      = await getAllRecords(domain);
    const filtered = all.filter((r) => r.platform?.toLowerCase().includes(platformArg));

    await ctx.reply(
      formatRecordList(filtered, `Records — "${platformArg}"`),
      { parse_mode: 'Markdown' }
    );
  } catch (err) {
    logger.error('/platform failed', { error: err.message });
    await ctx.reply('❌ Could not filter by platform.');
  }
}

module.exports = {
  handleStart,
  handleHelp,
  handleTotal,
  handleLast,
  handlePending,
  handleMonth,
  handleId,
  handlePlatform,
};
