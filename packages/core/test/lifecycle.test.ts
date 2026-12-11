import { describe, expect, it } from 'vitest';
import { canTransition, createPayoutRecord, InvalidTransitionError, isTerminal, transition } from '../src/index.js';

describe('payout lifecycle', () => {
  it('walks the happy path', () => {
    let record = createPayoutRecord('p1', 'key-1');
    for (const state of [
      'ELIGIBILITY_CHECK',
      'QUOTE_RECEIVED',
      'AWAITING_APPROVAL',
      'ALLOWANCE_ACTIVE',
      'CRYPTO_SENT',
      'CRYPTO_RECEIVED',
      'FIAT_PAYOUT_PENDING',
      'COMPLETED',
    ] as const) {
      record = transition(record, state);
    }
    expect(record.status.state).toBe('COMPLETED');
    expect(record.history).toHaveLength(9);
    expect(isTerminal('COMPLETED')).toBe(true);
  });

  it('rejects moves the lifecycle does not allow', () => {
    const record = createPayoutRecord('p1', 'key-1');
    expect(() => transition(record, 'CRYPTO_SENT')).toThrow(InvalidTransitionError);
    expect(canTransition('COMPLETED', 'REFUND_PENDING')).toBe(false);
  });

  it('lets an expired quote be replaced by a fresh one', () => {
    expect(canTransition('QUOTE_EXPIRED', 'QUOTE_RECEIVED')).toBe(true);
  });

  it('routes a failed payout to a refund', () => {
    expect(canTransition('PAYOUT_FAILED', 'REFUND_PENDING')).toBe(true);
    expect(canTransition('REFUND_PENDING', 'REFUNDED')).toBe(true);
  });
});
