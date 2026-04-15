'use strict';

/**
 * QA — sequential button-driven question flow
 *
 * Replaces the old numbered-answer batch message.
 * Questions are asked one at a time with inline buttons where applicable.
 *
 * Address questions  → [ ✓ Confirm ]  [ ✗ Edit ]
 *   ✓ Confirm → accepts the guess and moves on
 *   ✗ Edit    → prompts for free-text correction
 *
 * Remarks question   → [ Skip ]
 *   Skip  → leaves remarks blank and logs the record
 *   Typing → captures the text as remarks
 *
 * Callback data:  qa|<type>|<action>
 *   type:   pickup | dropoff | remarks
 *   action: confirm | edit | skip
 *
 * Entry point:  sendNextQuestion(ctx, domain)
 *   Called by pipeline.js after extraction, and by text.js after each free-text answer.
 */

const { Markup }    = require('telegraf');
const { getData, setData, setState } = require('../session');
const { getDefaultDomain }           = require('../../domains/registry');
const logger                         = require('../../utils/logger');

// Imported inside functions to avoid circular dependency with pipeline.js
function getLogRecord() {
  return require('../pipeline').logRecord;
}

// ── Entry point ────────────────────────────────────────────────────────────────

async function sendNextQuestion(ctx, domain) {
  const userId  = ctx.from.id;
  const session = getData(userId);

  if (!session) return;

  const qIndex    = session.qIndex ?? 0;
  const questions = session.questions || [];

  if (qIndex >= questions.length) {
    return getLogRecord()(ctx, domain);
  }

  const q = questions[qIndex];

  if (q.type === 'pickup' || q.type === 'dropoff') {
    const label   = q.type === 'pickup' ? 'Pickup' : 'Dropoff';
    const newState = q.type === 'pickup' ? 'AWAITING_PICKUP_CONFIRM' : 'AWAITING_DROPOFF_CONFIRM';

    const msg = `*${label}:* _${q.original}_\n\nMy guess:\n${q.guess}`;
    const keyboard = Markup.inlineKeyboard([[
      Markup.button.callback('✓ Confirm', `qa|${q.type}|confirm`),
      Markup.button.callback('✗ Edit',    `qa|${q.type}|edit`),
    ]]);

    setState(userId, newState);
    await ctx.reply(msg, { parse_mode: 'Markdown', ...keyboard });

  } else if (q.type === 'remarks') {
    const keyboard = Markup.inlineKeyboard([[
      Markup.button.callback('Skip', 'qa|remarks|skip'),
    ]]);

    setState(userId, 'AWAITING_REMARKS');
    await ctx.reply(
      'Any remarks? _(client name, purpose, etc.)_\n\nType below or tap Skip:',
      { parse_mode: 'Markdown', ...keyboard }
    );
  }
}

// ── Callback handler ───────────────────────────────────────────────────────────

async function handleQaCallback(ctx) {
  const parts  = ctx.callbackQuery.data.split('|');
  const type   = parts[1]; // pickup | dropoff | remarks
  const action = parts[2]; // confirm | edit | skip

  const userId  = ctx.from.id;
  const domain  = getDefaultDomain();
  const session = getData(userId);

  if (!session) {
    await ctx.answerCbQuery('Session expired — please send your screenshot again.');
    return ctx.deleteMessage().catch(() => {});
  }

  const { fields, questions } = session;
  const qIndex = session.qIndex ?? 0;
  const q      = questions[qIndex];

  if (action === 'confirm') {
    if (type === 'pickup')  fields.pickup  = q.guess;
    if (type === 'dropoff') fields.dropoff = q.guess;

    session.qIndex = qIndex + 1;
    setData(userId, session);

    await ctx.answerCbQuery('✓ Confirmed');
    await ctx.deleteMessage().catch(() => {});
    await sendNextQuestion(ctx, domain);

  } else if (action === 'edit') {
    const label    = type === 'pickup' ? 'pickup' : 'dropoff';
    const newState = type === 'pickup' ? 'AWAITING_PICKUP_TEXT' : 'AWAITING_DROPOFF_TEXT';

    setState(userId, newState);
    await ctx.answerCbQuery();
    await ctx.editMessageText(
      `Type the correct ${label} address:`,
      { reply_markup: { inline_keyboard: [] } }
    );

  } else if (action === 'skip') {
    session.qIndex = qIndex + 1;
    setData(userId, session);

    await ctx.answerCbQuery('Skipped');
    await ctx.deleteMessage().catch(() => {});
    await sendNextQuestion(ctx, domain);
  }
}

module.exports = { sendNextQuestion, handleQaCallback };
