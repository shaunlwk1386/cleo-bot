'use strict';

// Maps common currency symbols to ISO codes
// Extend this if you travel to more countries
const SYMBOL_MAP = {
  'S$':  'SGD',
  'SG$': 'SGD',
  '$':   'SGD', // default for Singapore context
  'RM':  'MYR',
  'Rp':  'IDR',
  '฿':   'THB',
  '₱':   'PHP',
  '₫':   'VND',
};

// Converts a raw currency string (symbol or code) to an ISO code
function normalizeCurrency(raw) {
  if (!raw) return null;

  const trimmed = String(raw).trim();
  const upper = trimmed.toUpperCase();

  // Already an ISO code (3 letters)
  if (/^[A-Z]{3}$/.test(upper)) return upper;

  // Try symbol map (longest match first to avoid '$' matching 'S$')
  const sorted = Object.entries(SYMBOL_MAP).sort((a, b) => b[0].length - a[0].length);
  for (const [symbol, code] of sorted) {
    if (trimmed.startsWith(symbol)) return code;
  }

  return trimmed || null;
}

// Format a numeric amount with its currency code, e.g. "SGD 14.50"
function formatAmount(amount, currency = 'SGD') {
  if (amount == null || amount === '' || isNaN(Number(amount))) return 'N/A';
  return `${currency || 'SGD'} ${parseFloat(amount).toFixed(2)}`;
}

module.exports = { normalizeCurrency, formatAmount };
