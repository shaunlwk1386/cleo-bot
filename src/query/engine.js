'use strict';

const Anthropic = require('@anthropic-ai/sdk');
const {
  currentYearMonth, startOfMonth, endOfMonth,
  startOfWeek, endOfWeek,
  startOfQuarter, endOfQuarter, currentQuarter, parseQuarter,
} = require('../utils/date');
const { formatRecordList, formatSummary, formatMonthSummary, formatRecordDetail, formatAmount } = require('./formatters');
const logger = require('../utils/logger');

const client = new Anthropic.Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const MODEL  = process.env.CLAUDE_MODEL || 'claude-opus-4-6';

/**
 * QUERY ENGINE
 *
 * parseIntent()   — Claude classifies the user's text into a structured intent
 * executeIntent() — runs that intent against the records array
 *
 * To add a new query type:
 *   1. Add an example in the parseIntent() prompt
 *   2. Add a case in executeIntent()
 */

// ── Intent parsing ─────────────────────────────────────────────────────────────

async function parseIntent(query) {
  const ym  = currentYearMonth();
  const { year, quarter } = currentQuarter();

  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 512,
    messages: [
      {
        role: 'user',
        content:
`You are a query parser for a personal transport claims bot.
Parse the user query into a structured intent. Return ONLY valid JSON — no markdown.

Current year-month: ${ym}
Current quarter: Q${quarter} ${year}
Today: ${new Date().toISOString().split('T')[0]}

Return: { "type": string, "params": object }

Supported types:
- TOTAL_MONTH      { "month": "YYYYMM" }
- SUMMARY_WEEK     { "date": "YYYY-MM-DD" }         — week containing this date
- SUMMARY_QUARTER  { "year": number, "quarter": 1-4 }
- LIST_LAST_N      { "n": number }
- LIST_BY_PLATFORM { "platform": string }
- LIST_BY_MONTH    { "month": "YYYYMM" }
- LIST_PENDING     {}
- LIST_APPROVED    {}
- LIST_ABOVE       { "amount": number, "currency": string }
- LIST_BELOW       { "amount": number, "currency": string }
- GET_BY_ID        { "claimId": string }
- LIST_MISSING     { "field": string }
- ALL_TIME_TOTAL   {}
- UNKNOWN          {}

Examples:
"summary for this month"            → { "type": "TOTAL_MONTH", "params": {} }
"summary for april"                 → { "type": "TOTAL_MONTH", "params": { "month": "202604" } }
"summary for week of 14 apr"        → { "type": "SUMMARY_WEEK", "params": { "date": "2026-04-14" } }
"summary for this week"             → { "type": "SUMMARY_WEEK", "params": { "date": "${new Date().toISOString().split('T')[0]}" } }
"summary for quarter Q1 2026"       → { "type": "SUMMARY_QUARTER", "params": { "year": 2026, "quarter": 1 } }
"summary for this quarter"          → { "type": "SUMMARY_QUARTER", "params": { "year": ${year}, "quarter": ${quarter} } }
"show last 10"                      → { "type": "LIST_LAST_N", "params": { "n": 10 } }
"all grab rides"                    → { "type": "LIST_BY_PLATFORM", "params": { "platform": "Grab" } }
"pending"                           → { "type": "LIST_PENDING", "params": {} }
"claims above 20"                   → { "type": "LIST_ABOVE", "params": { "amount": 20, "currency": "SGD" } }
"what do i have for TRP-202604-003" → { "type": "GET_BY_ID", "params": { "claimId": "TRP-202604-003" } }
"missing pickup"                    → { "type": "LIST_MISSING", "params": { "field": "pickup" } }
"grand total"                       → { "type": "ALL_TIME_TOTAL", "params": {} }

User query: "${query}"`,
      },
    ],
  });

  const raw = response.content[0].text.trim()
    .replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();

  try {
    return JSON.parse(raw);
  } catch (err) {
    logger.error('Intent parse failed', { raw, error: err.message });
    return { type: 'UNKNOWN', params: {} };
  }
}

// ── Intent execution ───────────────────────────────────────────────────────────

function executeIntent(intent, records, domain) {
  const { type, params = {} } = intent;
  const currency = records.find((r) => r.currency)?.currency || 'SGD';

  function sum(recs) {
    return Math.round(recs.reduce((s, r) => s + (parseFloat(r.amount) || 0), 0) * 100) / 100;
  }

  function inRange(start, end) {
    return records.filter((r) => r.trip_date >= start && r.trip_date <= end);
  }

  switch (type) {

    case 'TOTAL_MONTH': {
      const ym      = params.month || currentYearMonth();
      const matched = inRange(startOfMonth(ym), endOfMonth(ym));
      return formatMonthSummary({ count: matched.length, total: sum(matched), currency, records: matched }, ym);
    }

    case 'SUMMARY_WEEK': {
      const date    = params.date || new Date().toISOString().split('T')[0];
      const start   = startOfWeek(date);
      const end     = endOfWeek(date);
      const matched = inRange(start, end);
      const label   = `Week of ${start} – ${end}`;
      return formatSummary({ count: matched.length, total: sum(matched), currency, records: matched, label });
    }

    case 'SUMMARY_QUARTER': {
      const year    = params.year    || currentQuarter().year;
      const quarter = params.quarter || currentQuarter().quarter;
      const start   = startOfQuarter(year, quarter);
      const end     = endOfQuarter(year, quarter);
      const matched = inRange(start, end);
      const label   = `Q${quarter} ${year}`;
      return formatSummary({ count: matched.length, total: sum(matched), currency, records: matched, label });
    }

    case 'LIST_LAST_N': {
      const n    = Math.min(params.n || 5, 20);
      const last = records.filter((r) => r.claim_id).slice(-n).reverse();
      return formatRecordList(last, `Last ${n}`);
    }

    case 'LIST_BY_PLATFORM': {
      const p        = (params.platform || '').toLowerCase();
      const filtered = records.filter((r) =>
        r.platform?.toLowerCase().includes(p) || r.vendor?.toLowerCase().includes(p)
      );
      return formatRecordList(filtered, params.platform || p);
    }

    case 'LIST_BY_MONTH': {
      const ym      = params.month || currentYearMonth();
      const matched = inRange(startOfMonth(ym), endOfMonth(ym));
      return formatRecordList(matched, ym);
    }

    case 'LIST_PENDING': {
      return formatRecordList(records.filter((r) => r.status === 'needs_review'), 'Needs review');
    }

    case 'LIST_APPROVED': {
      return formatRecordList(records.filter((r) => r.status === 'approved'), 'Approved');
    }

    case 'LIST_ABOVE': {
      const t = params.amount || 0;
      return formatRecordList(
        records.filter((r) => parseFloat(r.amount) > t),
        `Above ${params.currency || 'SGD'} ${t}`
      );
    }

    case 'LIST_BELOW': {
      const t = params.amount || 0;
      return formatRecordList(
        records.filter((r) => parseFloat(r.amount) < t),
        `Below ${params.currency || 'SGD'} ${t}`
      );
    }

    case 'GET_BY_ID': {
      const id  = (params.claimId || '').toUpperCase();
      const rec = records.find((r) => r.claim_id?.toUpperCase().includes(id));
      if (!rec) return `No record found for "${params.claimId}".`;
      return formatRecordDetail(rec);
    }

    case 'LIST_MISSING': {
      const field    = params.field || '';
      const filtered = records.filter((r) => !r[field] || String(r[field]).trim() === '');
      return formatRecordList(filtered, `Missing: ${field}`);
    }

    case 'ALL_TIME_TOTAL': {
      const total = sum(records);
      return `*All-time*\n\nTrips: ${records.length}\nTotal: *${formatAmount(total, currency)}*`;
    }

    default:
      return (
        `Didn't catch that.\n\n` +
        `Try: _"summary for this month"_, _"summary for Q1 2026"_, _"last 5 trips"_, _"all Grab rides"_\n` +
        `or /help`
      );
  }
}

module.exports = { parseIntent, executeIntent };
