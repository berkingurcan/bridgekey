import { describe, expect, it } from 'vitest';
import { isQuoteExpired, rankQuotes, type OffRampQuote } from '../src/index.js';

function quote(providerId: string, netPayout: string, quoteType: OffRampQuote['quoteType'], supported = true): OffRampQuote {
  return {
    providerId,
    inputAsset: 'USDC',
    inputNetwork: 'stellar',
    inputAmount: '500',
    outputCurrency: 'BRL',
    grossPayout: netPayout,
    totalFees: '0',
    netPayout,
    exchangeRate: '5.5',
    payoutMethod: 'pix',
    estimatedArrival: 'minutes',
    quoteExpiresAt: '2026-12-10T12:30:00Z',
    eligibility: { supported, passportSupported: true, localBankRequired: true, kycLevel: 'full' },
    quoteType,
  };
}

describe('rankQuotes', () => {
  it('keeps live and indicative quotes apart and sorts each by net payout', () => {
    const ranked = rankQuotes([
      quote('a', '2700.00', 'live'),
      quote('b', '2750.00', 'indicative'),
      quote('c', '2722.50', 'live'),
      quote('d', '2800.00', 'live', false),
    ]);
    expect(ranked.live.map((q) => q.providerId)).toEqual(['c', 'a']);
    expect(ranked.indicative.map((q) => q.providerId)).toEqual(['b']);
  });

  it('refuses to rank across currencies', () => {
    expect(() => rankQuotes([quote('a', '1', 'live'), { ...quote('b', '1', 'live'), outputCurrency: 'PHP' }])).toThrow();
  });

  it('detects expired quotes', () => {
    const q = quote('a', '1', 'live');
    expect(isQuoteExpired(q, new Date('2026-12-10T12:29:59Z'))).toBe(false);
    expect(isQuoteExpired(q, new Date('2026-12-10T12:30:00Z'))).toBe(true);
  });
});
