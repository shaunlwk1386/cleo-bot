'use strict';

/**
 * STATUS — generic lifecycle states used across all domains.
 *
 * UN_SUBMITTED — Default when Cleo logs a record. Awaiting submission.
 * SUBMITTED    — Manually marked as submitted for reimbursement.
 * DUPLICATE    — Matches an existing record; not stored again.
 * REJECTED     — Manually marked as invalid or not claimable.
 */
const STATUS = Object.freeze({
  UN_SUBMITTED: 'un-submitted',
  SUBMITTED:    'submitted',
  DUPLICATE:    'duplicate',
  REJECTED:     'rejected',
});

/**
 * AI parser confidence below this threshold → auto-flagged as NEEDS_REVIEW.
 * Applies across all domains.
 */
const REVIEW_THRESHOLD = 0.70;

module.exports = { STATUS, REVIEW_THRESHOLD };
