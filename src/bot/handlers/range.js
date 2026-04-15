'use strict';

/**
 * RANGE HANDLER — inline calendar for date range spending summary
 *
 * Flow:
 *   User taps "📅 Range" → calendar shown for start date
 *   Pick start → calendar refreshes, past/before-start dates disabled
 *   Pick end → summary shown, calendar message deleted
 *   ✕ Cancel → message deleted, no action
 *
 * Callback data format (pipe-delimited, max 64 bytes):
 *   cal|_                        → no-op (blank/disabled cells)
 *   cal|cancel                   → delete message
 *   cal|nav|YYYYMM|SD            → navigate to month (SD = start date or _)
 *   cal|day|YYYYMMDD|SD          → day tapped
 */

const { Markup }     = require('telegraf');
const dayjs          = require('dayjs');
const utc            = require('dayjs/plugin/utc');
const timezone       = require('dayjs/plugin/timezone');
const customParse    = require('dayjs/plugin/customParseFormat');

dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.extend(customParse);

const { getAllRecords }     = require('../../storage/sheets');
const { getDefaultDomain } = require('../../domains/registry');
const { formatRangeSummary, formatDateDisplay } = require('../../query/formatters');
const logger               = require('../../utils/logger');

const TZ = process.env.TIMEZONE || 'Asia/Singapore';

// ── Calendar builder ───────────────────────────────────────────────────────────

function buildCalendar(yearMonth, startDate) {
  const ym    = dayjs(yearMonth, 'YYYYMM');
  const today = dayjs().tz(TZ);
  const sd    = startDate || '_';

  // Offset: Mon = 0 … Sun = 6
  const offset = (ym.startOf('month').day() + 6) % 7;

  const monthLabel = ym.format('MMM YYYY');
  const title = startDate
    ? `📅 *${monthLabel}*\nStart: ${formatDateDisplay(dayjs(startDate, 'YYYYMMDD').format('YYYY-MM-DD'))} ✓\n\nNow pick the end date:`
    : `📅 *${monthLabel}*\n\nPick the start date:`;

  const rows = [];

  // Day-of-week header
  rows.push(['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) =>
    Markup.button.callback(d, 'cal|_')
  ));

  let week = [];

  // Leading blanks
  for (let i = 0; i < offset; i++) {
    week.push(Markup.button.callback(' ', 'cal|_'));
  }

  for (let day = 1; day <= ym.daysInMonth(); day++) {
    const dateStr = ym.date(day).format('YYYYMMDD');
    const isoStr  = ym.date(day).format('YYYY-MM-DD');
    const isFuture     = ym.date(day).isAfter(today, 'day');
    const isBeforeStart = startDate && dateStr < startDate;
    const isStart      = startDate && dateStr === startDate;

    const disabled = isFuture || isBeforeStart;
    const label    = isStart ? `·${day}·` : String(day);
    const cb       = disabled ? 'cal|_' : `cal|day|${dateStr}|${sd}`;

    week.push(Markup.button.callback(label, cb));

    if (week.length === 7) {
      rows.push(week);
      week = [];
    }
  }

  // Trailing blanks
  if (week.length > 0) {
    while (week.length < 7) week.push(Markup.button.callback(' ', 'cal|_'));
    rows.push(week);
  }

  // Navigation row
  const prevYM    = ym.subtract(1, 'month').format('YYYYMM');
  const nextYM    = ym.add(1, 'month').format('YYYYMM');
  const canGoBack = ym.isAfter(today.subtract(23, 'month'), 'month');
  const canGoNext = ym.isBefore(today, 'month');

  rows.push([
    canGoBack
      ? Markup.button.callback(`◀ ${ym.subtract(1, 'month').format('MMM')}`, `cal|nav|${prevYM}|${sd}`)
      : Markup.button.callback(' ', 'cal|_'),
    canGoNext
      ? Markup.button.callback(`${ym.add(1, 'month').format('MMM')} ▶`, `cal|nav|${nextYM}|${sd}`)
      : Markup.button.callback(' ', 'cal|_'),
  ]);

  rows.push([Markup.button.callback('✕ Cancel', 'cal|cancel')]);

  return { title, keyboard: Markup.inlineKeyboard(rows) };
}

// ── Entry point (from persistent keyboard button) ──────────────────────────────

async function handleRange(ctx) {
  const yearMonth = dayjs().tz(TZ).format('YYYYMM');
  const { title, keyboard } = buildCalendar(yearMonth, null);
  await ctx.reply(title, { parse_mode: 'Markdown', ...keyboard });
}

// ── Callback handler (registered with bot.action(/^cal\|/, ...)) ───────────────

async function handleCalendarCallback(ctx) {
  const data   = ctx.callbackQuery.data;
  const parts  = data.split('|');
  const action = parts[1];

  if (action === '_') {
    return ctx.answerCbQuery();
  }

  if (action === 'cancel') {
    await ctx.answerCbQuery('Cancelled');
    return ctx.deleteMessage().catch(() => {});
  }

  if (action === 'nav') {
    const [,, yearMonth, rawSd] = parts;
    const sd = rawSd === '_' ? null : rawSd;
    const { title, keyboard } = buildCalendar(yearMonth, sd);
    await ctx.answerCbQuery();
    return ctx.editMessageText(title, { parse_mode: 'Markdown', ...keyboard });
  }

  if (action === 'day') {
    const [,, dateStr, rawSd] = parts;

    if (rawSd === '_') {
      // First pick → becomes start date; re-show calendar for end pick
      const yearMonth = dateStr.slice(0, 6);
      const { title, keyboard } = buildCalendar(yearMonth, dateStr);
      await ctx.answerCbQuery('Start date set ✓');
      return ctx.editMessageText(title, { parse_mode: 'Markdown', ...keyboard });
    }

    // Second pick → compute range summary
    await ctx.answerCbQuery();
    await ctx.deleteMessage().catch(() => {});

    const start = dayjs(rawSd,   'YYYYMMDD').format('YYYY-MM-DD');
    const end   = dayjs(dateStr, 'YYYYMMDD').format('YYYY-MM-DD');

    try {
      const domain  = getDefaultDomain();
      const all     = await getAllRecords(domain);
      const inRange = all.filter((r) => r.trip_date >= start && r.trip_date <= end);
      const total   = inRange.reduce((sum, r) => sum + (parseFloat(r.amount) || 0), 0);
      const currency = inRange.find((r) => r.currency)?.currency || 'SGD';

      const reply = formatRangeSummary({
        start,
        end,
        count:    inRange.length,
        total:    Math.round(total * 100) / 100,
        currency,
        records:  inRange,
        domain,
      });

      await ctx.reply(reply, { parse_mode: 'Markdown' });
    } catch (err) {
      logger.error('Range query failed', { error: err.message });
      await ctx.reply('Something went wrong fetching that range.');
    }
  }
}

module.exports = { handleRange, handleCalendarCallback };
