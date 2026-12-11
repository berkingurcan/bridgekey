import { describe, expect, it } from 'vitest';
import { advanceTo, createPayoutRecord, parseAmount, SandboxLedger, transition, type QuoteRequest } from '@bridgekey/core';
import { SandboxProvider } from '../src/index.js';

const request: QuoteRequest = {
  user: { residenceCountry: 'TR', citizenship: 'TR', idTypes: ['passport'], hasLocalBankAccount: false },
  destination: { country: 'BR', currency: 'BRL', method: 'pix' },
  inputAsset: 'USDC',
  inputNetwork: 'stellar',
  inputAmount: '500',
};

function setup() {
  let clock = new Date('2026-12-10T12:00:00Z');
  const now = () => clock;
  const ledger = new SandboxLedger(now);
  const provider = new SandboxProvider(ledger, async () => '5.500000', now);
  const tick = (ms: number) => {
    clock = new Date(clock.getTime() + ms);
  };
  return { ledger, provider, tick };
}

describe('SandboxProvider', () => {
  it('returns live-style quotes that say they are test money', async () => {
    const { provider } = setup();
    const quote = await provider.getQuote(request);
    expect(quote.quoteType).toBe('live');
    expect(quote.sandbox).toBe(true);
    expect(quote.providerQuoteId).toMatch(/^sbx-quote-/);
    // 500 * 5.5 * (1 - 0.4%) = 2739.00 gross; 0.5% fee = 13.69
    expect(quote.netPayout).toBe('2725.31');
  });

  it('gives every order its own deposit address, so no memo is needed', async () => {
    const { provider } = setup();
    const quote = await provider.getQuote(request);
    const a = await provider.createPayout({ quote, beneficiary: {}, idempotencyKey: 'a' });
    const b = await provider.createPayout({ quote, beneficiary: {}, idempotencyKey: 'b' });
    expect(a.deposit.address).not.toBe(b.deposit.address);
    expect(a.deposit.memo).toBeUndefined();
  });

  it('moves a paid order through every stage, and only once the deposit lands', async () => {
    const { provider, ledger, tick } = setup();
    const quote = await provider.getQuote(request);
    const order = await provider.createPayout({ quote, beneficiary: {}, idempotencyKey: 'k' });
    expect((await provider.getTransactionStatus(order.transactionId)).state).toBe('AWAITING_APPROVAL');

    ledger.record('USDC', order.deposit.address, parseAmount('500', 7));
    expect((await provider.getTransactionStatus(order.transactionId)).state).toBe('CRYPTO_SENT');
    tick(2_000);
    expect((await provider.getTransactionStatus(order.transactionId)).state).toBe('CRYPTO_RECEIVED');
    tick(2_000);
    expect((await provider.getTransactionStatus(order.transactionId)).state).toBe('FIAT_PAYOUT_PENDING');
    tick(5_000);
    expect((await provider.getTransactionStatus(order.transactionId)).state).toBe('COMPLETED');
  });

  it('does not pay out a short deposit', async () => {
    const { provider, ledger, tick } = setup();
    const quote = await provider.getQuote(request);
    const order = await provider.createPayout({ quote, beneficiary: {}, idempotencyKey: 'k' });
    ledger.record('USDC', order.deposit.address, parseAmount('499', 7));
    tick(60_000);
    expect((await provider.getTransactionStatus(order.transactionId)).state).toBe('CRYPTO_SENT');
  });
});

describe('advanceTo', () => {
  const sent = ['ELIGIBILITY_CHECK', 'QUOTE_RECEIVED', 'AWAITING_APPROVAL', 'ALLOWANCE_ACTIVE', 'CRYPTO_SENT'] as const;
  const base = sent.reduce((r, s) => transition(r, s), createPayoutRecord('p', 'k'));

  it('records every stage a poll skipped', () => {
    const done = advanceTo(base, 'COMPLETED');
    expect(done.history.map((h) => h.state).slice(-4)).toEqual(['CRYPTO_SENT', 'CRYPTO_RECEIVED', 'FIAT_PAYOUT_PENDING', 'COMPLETED']);
  });

  it('ignores a report that is not ahead', () => {
    expect(advanceTo(base, 'AWAITING_APPROVAL')).toBe(base);
    expect(advanceTo(base, 'CRYPTO_SENT')).toBe(base);
  });
});
