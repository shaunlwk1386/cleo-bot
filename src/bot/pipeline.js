'use strict';

/**
 * PIPELINE — ingestion orchestrator
 *
 * Flow per screenshot:
 *
 *   receive → extract → [retake if fields missing] →
 *   look up ambiguous addresses → ask ALL questions in one message →
 *   parse answers → log → confirm → process next in queue
 *
 * Only one reply is needed from the user per screenshot.
 * Questions are numbered; answers can be numbered or just line-by-line.
 *
 * Entry points (called from handlers):
 *   startProcessing()    — photo received while IDLE
 *   handleRetake()       — new photo while AWAITING_RETAKE
 *   handleAnswersReply() — text while AWAITING_ANSWERS
 */

const Anthropic = require('@anthropic-ai/sdk');
const { extractFromImage }    = require('../pipeline/extractor');
const { checkDuplicate }      = require('../pipeline/deduplicator');
const { uploadScreenshot }    = require('../storage/drive');
const { appendRecord, updateRecord, getAllRecords, getCurrentMonthSummary } = require('../storage/sheets');
const { formatConfirmation }  = require('../query/formatters');
const { nowFormatted }        = require('../utils/date');
const { setState, getData, setData, reset, dequeue, queueLength, incrementBatchCompleted, getBatch } = require('./session');
const { sendNextQuestion }    = require('./handlers/qa');
const { lookupKnown } = require('../config/address-book');
const logger                  = require('../utils/logger');

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const MODEL     = process.env.CLAUDE_MODEL || 'claude-opus-4-6';

const REQUIRED_FIELDS = ['trip_date', 'booking_ref', 'platform', 'amount', 'pickup', 'dropoff'];

// ── Address detection ──────────────────────────────────────────────────────────

function isAddressLike(text) {
  if (!text || !text.trim()) return false;
  if (/\d/.test(text)) return true;
  if (/#/.test(text))  return true;
  if (/\b(blk|block|jln|jalan|lor|lorong|ave|avenue|road|rd|drive|dr|crescent|cres|close|cl|walk|way|terrace|place|pl|lane|ln|street|st)\b/i.test(text)) return true;
  return false;
}

async function lookupAddress(locationName) {
  const response = await anthropic.messages.create({
    model:      MODEL,
    max_tokens: 150,
    messages: [{
      role:    'user',
      content: `Singapore context. What is the full address of "${locationName}"? Return only the address on one line, nothing else. Give your best guess if unsure.`,
    }],
  });
  return response.content[0].text.trim();
}

// ── Entry points ───────────────────────────────────────────────────────────────

async function startProcessing(ctx, buffer, mimeType, tgFileId, tgMessageId, domain) {
  const userId = ctx.from.id;

  // Claim state immediately — prevents race conditions and ensures any
  // text messages arriving during async work are not misrouted
  setState(userId, 'PROCESSING');

  const { total } = getBatch(userId);
  await ctx.reply(total > 1 ? `Working on it.` : `On it.`);

  try {
    // ── Extract ──────────────────────────────────────────────────────────────
    const { extracted } = await extractFromImage(buffer, mimeType, domain.extractionPrompt);
    domain.validate(extracted);

    // ── Required field check ──────────────────────────────────────────────
    const missing = REQUIRED_FIELDS.filter((f) => {
      const v = extracted[f];
      return v == null || String(v).trim() === '';
    });

    if (missing.length > 0) {
      const names = missing.map(friendlyFieldName).join(', ');
      setState(userId, 'AWAITING_RETAKE');
      setData(userId, { buffer, mimeType, tgFileId, tgMessageId });
      await ctx.reply(
        `I couldn't read everything I need.\n\nMissing: *${names}*\n\nPlease send a clearer screenshot showing ${missing.length === 1 ? 'this field' : 'these fields'}.`,
        { parse_mode: 'Markdown' }
      );
      return;
    }

    // ── Duplicate check ───────────────────────────────────────────────────
    const existing = await getAllRecords(domain);
    const { isDuplicate, matchedRef, reason } = checkDuplicate(extracted, tgFileId, existing, domain);

    if (isDuplicate) {
      await ctx.reply(
        `Already have this one.\n\nMatches \`${matchedRef}\`.\n_${reason}_`,
        { parse_mode: 'Markdown' }
      );
      incrementBatchCompleted(userId);
      reset(userId);
      await processNextInQueue(ctx, domain);
      return;
    }

    // ── Address lookups (run in parallel) ────────────────────────────────
    const fields = { ...extracted, currency: extracted.currency || 'SGD' };

    const [pickupGuess, dropoffGuess] = await Promise.all([
      isAddressLike(fields.pickup)  ? null : (lookupKnown(fields.pickup)  ?? lookupAddress(fields.pickup).catch(() => null)),
      isAddressLike(fields.dropoff) ? null : (lookupKnown(fields.dropoff) ?? lookupAddress(fields.dropoff).catch(() => null)),
    ]);

    // ── Build question list ───────────────────────────────────────────────
    // Each question: { type, label, original, guess }
    const questions = [];

    if (pickupGuess !== null) {
      questions.push({ type: 'pickup',  label: 'Pickup',  original: fields.pickup,  guess: pickupGuess });
    }
    if (dropoffGuess !== null) {
      questions.push({ type: 'dropoff', label: 'Dropoff', original: fields.dropoff, guess: dropoffGuess });
    }
    questions.push({ type: 'remarks', label: 'Remarks' });

    // ── Save state and start sequential question flow ─────────────────────
    setData(userId, { buffer, mimeType, tgFileId, tgMessageId, fields, questions, qIndex: 0 });
    await sendNextQuestion(ctx, domain);

  } catch (err) {
    logger.error('startProcessing failed', { error: err.message, stack: err.stack });
    reset(userId);
    await ctx.reply(`Something went wrong processing that screenshot. Moving on.`);
    await processNextInQueue(ctx, domain);
  }
}

async function handleRetake(ctx, buffer, mimeType, tgFileId, tgMessageId, domain) {
  const userId = ctx.from.id;
  reset(userId);
  await startProcessing(ctx, buffer, mimeType, tgFileId, tgMessageId, domain);
}

/**
 * Called when the user sends their numbered answers.
 * Parses line-by-line answers (with or without "1." prefixes) and maps
 * them back to the question list stored in the session.
 */
async function handleAnswersReply(ctx, domain) {
  const userId  = ctx.from.id;
  const session = getData(userId);

  if (!session) {
    await ctx.reply('Something went wrong. Please send your screenshot again.');
    reset(userId);
    return;
  }

  const { fields, questions } = session;

  // Parse answers — strip optional "N." / "N)" prefix, split by newline
  const lines = ctx.message.text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => l.replace(/^\d+[.)]\s*/, '').trim());

  // Apply each answer to the corresponding question
  questions.forEach((q, i) => {
    const answer = lines[i] || '';
    const isYes  = /^yes$/i.test(answer);
    const isSkip = /^(skip|none|-|no)$/i.test(answer);

    if (q.type === 'pickup') {
      if (isYes && q.guess)    fields.pickup = q.guess;
      else if (!isSkip && answer) fields.pickup = answer;
      // else keep original
    } else if (q.type === 'dropoff') {
      if (isYes && q.guess)    fields.dropoff = q.guess;
      else if (!isSkip && answer) fields.dropoff = answer;
    } else if (q.type === 'remarks') {
      if (!isSkip && answer)   fields.remarks = answer;
    }
  });

  await logRecord(ctx, domain);
}

// ── Internal ───────────────────────────────────────────────────────────────────

async function logRecord(ctx, domain) {
  const userId  = ctx.from.id;
  const session = getData(userId);
  const { buffer, mimeType, tgFileId, fields } = session;

  try {
    const record = {
      status:            'un-submitted',
      trip_date:         fields.trip_date      || '',
      booking_ref:       fields.booking_ref    || '',
      platform:          fields.platform       || '',
      amount:            fields.amount != null ? String(fields.amount) : '',
      currency:          fields.currency       || 'SGD',
      pickup:            fields.pickup         || '',
      dropoff:           fields.dropoff        || '',
      remarks:           fields.remarks        || '',
      upload_date:       nowFormatted('YYYY-MM-DD'),
      upload_time:       nowFormatted('HH:mm'),
      drive_file_url:    '',
      parser_confidence: String(fields.confidence ?? 0),
      raw_json:          JSON.stringify(fields),
      tg_file_id:        tgFileId,
      domain:            domain.name,
    };

    await appendRecord(record, domain);

    // Drive upload — non-fatal
    let driveFileUrl = null;
    try {
      const { fileUrl } = await uploadScreenshot({
        buffer,
        mimeType,
        bookingRef: fields.booking_ref,
        platform:   fields.platform,
        tripDate:   fields.trip_date,
        amount:     fields.amount,
        currency:   fields.currency || 'SGD',
        domain,
      });
      await updateRecord('tg_file_id', tgFileId, { drive_file_url: fileUrl }, domain);
      driveFileUrl = fileUrl;
    } catch (driveErr) {
      logger.error('Drive upload failed — Sheets record preserved', { tgFileId, error: driveErr.message });
    }

    const monthlySummary = await getCurrentMonthSummary(domain);
    const reply = formatConfirmation({ domain, fields, driveFileUrl, monthlySummary });
    await ctx.reply(reply, { parse_mode: 'Markdown' });
    incrementBatchCompleted(userId);

  } catch (err) {
    logger.error('logRecord failed', { error: err.message, stack: err.stack });
    await ctx.reply(`Failed to log that one. Check logs for details.`);
    incrementBatchCompleted(userId);
  }

  reset(userId);
  await processNextInQueue(ctx, domain);
}

async function processNextInQueue(ctx, domain) {
  const userId = ctx.from.id;
  const { total, completed } = getBatch(userId);
  const next = dequeue(userId);

  if (!next) {
    // Queue drained — show summary if this was a batch
    if (total > 1) {
      await ctx.reply(`${completed}/${total} done.`);
    }
    return;
  }

  await ctx.reply(`${completed}/${total} done. Working on the next.`);
  await startProcessing(ctx, next.buffer, next.mimeType, next.tgFileId, next.tgMessageId, domain);
}

// ── Helpers ────────────────────────────────────────────────────────────────────

function friendlyFieldName(key) {
  const map = {
    trip_date:   'ride date',
    booking_ref: 'booking reference',
    platform:    'platform name',
    amount:      'amount',
    pickup:      'pickup location',
    dropoff:     'dropoff location',
  };
  return map[key] || key.replace(/_/g, ' ');
}

module.exports = {
  startProcessing,
  handleRetake,
  logRecord,
};
