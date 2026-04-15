'use strict';

/**
 * ADDRESS BOOK
 *
 * Known locations and their full addresses.
 * Cleo checks this before calling Claude for address guesses.
 *
 * Keys are lowercase — matching is case-insensitive and checks if the
 * extracted location name *contains* the key (so "Melville Park Blk 24"
 * will still match the "melville park" entry).
 *
 * To add a new address:
 *   'location name as it appears on receipts': 'Full address, Singapore XXXXXX',
 */
const ADDRESS_BOOK = {
  'melville park': 'Blk 24 Simei Street 1, Melville Park, Singapore 529946',
  'shopback':      '65 Pasir Panjang Rd, CAMPUS by ShopBack, Singapore 118506',
};

/**
 * Looks up a location in the address book.
 * Returns the stored address string, or null if not found.
 *
 * @param {string} locationName - The location as extracted from the receipt
 * @returns {string|null}
 */
function lookupKnown(locationName) {
  if (!locationName) return null;
  const lower = locationName.toLowerCase().trim();
  for (const [key, address] of Object.entries(ADDRESS_BOOK)) {
    if (lower.includes(key)) return address;
  }
  return null;
}

module.exports = { lookupKnown };
