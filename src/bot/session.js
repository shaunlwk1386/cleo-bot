'use strict';

/**
 * SESSION — in-memory state and queue manager
 *
 * One session per Telegram user ID. Tracks current conversation state,
 * the queue of waiting screenshots, and batch progress counters.
 *
 * States:
 *   IDLE             — waiting for the next photo
 *   PROCESSING       — extraction + address lookups in progress (set immediately
 *                      on photo receipt to block the race condition)
 *   AWAITING_RETAKE  — told user fields are missing, waiting for a new photo
 *   AWAITING_ANSWERS — sent the numbered question message, waiting for reply
 *
 * Batch counters persist across the whole queue until it drains:
 *   batchTotal     — total photos received in this batch
 *   batchCompleted — how many have been successfully logged
 */

const _sessions = new Map();

function _get(userId) {
  if (!_sessions.has(userId)) {
    _sessions.set(userId, {
      state:          'IDLE',
      data:           null,
      queue:          [],
      batchTotal:     0,
      batchCompleted: 0,
    });
  }
  return _sessions.get(userId);
}

// ── State ──────────────────────────────────────────────────────────────────────

function getState(userId) {
  return _get(userId).state;
}

function isIdle(userId) {
  return _get(userId).state === 'IDLE';
}

function setState(userId, state) {
  _get(userId).state = state;
}

// ── Data ───────────────────────────────────────────────────────────────────────

function getData(userId) {
  return _get(userId).data;
}

function setData(userId, data) {
  _get(userId).data = data;
}

// ── Queue ──────────────────────────────────────────────────────────────────────

function enqueue(userId, item) {
  _get(userId).queue.push(item);
}

function dequeue(userId) {
  return _get(userId).queue.shift() || null;
}

function queueLength(userId) {
  return _get(userId).queue.length;
}

// ── Batch tracking ─────────────────────────────────────────────────────────────

/** Call when the very first photo of a new batch starts processing. */
function startBatch(userId) {
  const s = _get(userId);
  s.batchTotal     = 1;
  s.batchCompleted = 0;
}

/** Call each time a photo is queued (after the first). */
function incrementBatchTotal(userId) {
  _get(userId).batchTotal += 1;
}

/** Call each time a photo is successfully logged. */
function incrementBatchCompleted(userId) {
  _get(userId).batchCompleted += 1;
}

function getBatch(userId) {
  const s = _get(userId);
  return { total: s.batchTotal, completed: s.batchCompleted };
}

// ── Reset ──────────────────────────────────────────────────────────────────────

/** Clears in-progress state and data. Queue and batch counters are preserved. */
function reset(userId) {
  const s = _get(userId);
  s.state = 'IDLE';
  s.data  = null;
}

module.exports = {
  getState,
  isIdle,
  setState,
  getData,
  setData,
  enqueue,
  dequeue,
  queueLength,
  startBatch,
  incrementBatchTotal,
  incrementBatchCompleted,
  getBatch,
  reset,
};
