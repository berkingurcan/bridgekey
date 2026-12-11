import type { PayoutState, PayoutStatus } from './types.js';

const TRANSITIONS: Record<PayoutState, readonly PayoutState[]> = {
  CREATED: ['ELIGIBILITY_CHECK'],
  ELIGIBILITY_CHECK: ['QUOTE_RECEIVED', 'KYC_REJECTED'],
  QUOTE_RECEIVED: ['AWAITING_APPROVAL', 'QUOTE_EXPIRED'],
  AWAITING_APPROVAL: ['ALLOWANCE_ACTIVE', 'QUOTE_EXPIRED'],
  ALLOWANCE_ACTIVE: ['CRYPTO_SENT', 'POLICY_REFUSED', 'QUOTE_EXPIRED'],
  CRYPTO_SENT: ['CRYPTO_RECEIVED', 'CRYPTO_NOT_RECEIVED'],
  CRYPTO_RECEIVED: ['FIAT_PAYOUT_PENDING'],
  FIAT_PAYOUT_PENDING: ['COMPLETED', 'PAYOUT_FAILED'],
  PAYOUT_FAILED: ['REFUND_PENDING'],
  REFUND_PENDING: ['REFUNDED'],
  // A fresh quote restarts the approval step.
  QUOTE_EXPIRED: ['QUOTE_RECEIVED'],
  COMPLETED: [],
  KYC_REJECTED: [],
  POLICY_REFUSED: [],
  CRYPTO_NOT_RECEIVED: [],
  REFUNDED: [],
};

export class InvalidTransitionError extends Error {
  constructor(
    readonly from: PayoutState,
    readonly to: PayoutState,
  ) {
    super(`Payout cannot move from ${from} to ${to}`);
    this.name = 'InvalidTransitionError';
  }
}

export interface PayoutRecord {
  id: string;
  /** The same key always maps to the same payout, so a payout can never start twice. */
  idempotencyKey: string;
  status: PayoutStatus;
  history: PayoutStatus[];
}

export function canTransition(from: PayoutState, to: PayoutState): boolean {
  return TRANSITIONS[from].includes(to);
}

export function isTerminal(state: PayoutState): boolean {
  return TRANSITIONS[state].length === 0;
}

export function createPayoutRecord(id: string, idempotencyKey: string, now: Date = new Date()): PayoutRecord {
  const status: PayoutStatus = { state: 'CREATED', updatedAt: now.toISOString() };
  return { id, idempotencyKey, status, history: [status] };
}

/** States a successful cash-out passes through after the USDC leaves the wallet, in order. */
export const AFTER_SEND_PATH: readonly PayoutState[] = ['CRYPTO_SENT', 'CRYPTO_RECEIVED', 'FIAT_PAYOUT_PENDING', 'COMPLETED'];

/**
 * Moves a record forward to what the provider reports, one allowed step at a time, so the history
 * shows every stage even when a poll skips some. A report that is not ahead of the record changes nothing.
 * Failure states are applied directly when the lifecycle allows them.
 */
export function advanceTo(record: PayoutRecord, reported: PayoutState, now: Date = new Date()): PayoutRecord {
  const current = record.status.state;
  if (current === reported) return record;
  if (canTransition(current, reported)) return transition(record, reported, undefined, now);
  const from = AFTER_SEND_PATH.indexOf(current);
  const to = AFTER_SEND_PATH.indexOf(reported);
  if (from === -1 || to <= from) return record;
  let next = record;
  for (const state of AFTER_SEND_PATH.slice(from + 1, to + 1)) next = transition(next, state, undefined, now);
  return next;
}

/** Returns a new record in state `to`. Throws InvalidTransitionError for a move the lifecycle does not allow. */
export function transition(record: PayoutRecord, to: PayoutState, detail?: string, now: Date = new Date()): PayoutRecord {
  if (!canTransition(record.status.state, to)) {
    throw new InvalidTransitionError(record.status.state, to);
  }
  const status: PayoutStatus = detail === undefined
    ? { state: to, updatedAt: now.toISOString() }
    : { state: to, updatedAt: now.toISOString(), detail };
  return { ...record, status, history: [...record.history, status] };
}
