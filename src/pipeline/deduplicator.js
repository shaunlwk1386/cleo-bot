'use strict';

const logger = require('../utils/logger');

/**
 * DEDUPLICATOR
 *
 * Three-tier duplicate check. Only triggers on strong signals — not on
 * loosely similar entries.
 *
 * Tier 1 — Exact Telegram file ID match → definitely the same screenshot
 * Tier 2 — Matching booking_ref → same trip receipt from the app
 * Tier 3 — Domain fingerprint (platform + date + amount) → likely same trip
 *
 * Tier 3 only fires if all three values are present and match exactly.
 * This prevents false positives on partial data.
 */
function checkDuplicate(newFields, tgFileId, existingRecords, domain) {
  for (const record of existingRecords) {

    // ── Tier 1: same Telegram file ─────────────────────────────────────────
    if (tgFileId && record.tg_file_id && tgFileId === record.tg_file_id) {
      const matchedRef = record.booking_ref || record.tg_file_id;
      logger.warn('Duplicate — exact file ID', { tgFileId, matchedRef });
      return {
        isDuplicate: true,
        matchedRef,
        reason:      'Identical screenshot already logged',
      };
    }

    // ── Tier 2: same booking reference ────────────────────────────────────
    const newRef = newFields.booking_ref?.trim().toLowerCase();
    const oldRef = record.booking_ref?.trim().toLowerCase();
    if (newRef && oldRef && newRef === oldRef) {
      logger.warn('Duplicate — matching booking ref', { ref: newRef });
      return {
        isDuplicate: true,
        matchedRef:  record.booking_ref,
        reason:      `Booking reference ${newFields.booking_ref} already logged`,
      };
    }

    // ── Tier 3: domain fingerprint (requires all fields to be present) ────
    if (typeof domain.fingerprint === 'function') {
      const newPrint = domain.fingerprint({ ...newFields, tg_file_id: tgFileId });
      const oldPrint = domain.fingerprint(record);

      // Only flag if both fingerprints are non-null and non-trivial
      if (newPrint && oldPrint && newPrint === oldPrint && !newPrint.startsWith('ref:')) {
        const matchedRef = record.booking_ref || '(unknown)';
        logger.warn('Duplicate — fingerprint match', { fingerprint: newPrint, matchedRef });
        return {
          isDuplicate: true,
          matchedRef,
          reason:      `Same platform, date, and amount as an existing record`,
        };
      }
    }
  }

  return { isDuplicate: false, matchedRef: null, reason: null };
}

module.exports = { checkDuplicate };
