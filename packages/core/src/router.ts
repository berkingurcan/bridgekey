import { currencyDecimals, parseAmount } from './money.js';
import type { OffRampQuote } from './types.js';

export interface RankedQuotes {
  /** Real provider quotes, best net payout first. */
  live: OffRampQuote[];
  /** Stored estimates, best net payout first. Shown separately, never mixed with live quotes. */
  indicative: OffRampQuote[];
}

/** Drops unsupported quotes and ranks the rest by net payout. All quotes must share one payout currency. */
export function rankQuotes(quotes: OffRampQuote[]): RankedQuotes {
  const supported = quotes.filter((q) => q.eligibility.supported);
  const currencies = new Set(supported.map((q) => q.outputCurrency));
  if (currencies.size > 1) {
    throw new Error(`Cannot rank quotes in different currencies: ${[...currencies].join(', ')}`);
  }
  const byNet = (a: OffRampQuote, b: OffRampQuote): number => {
    const decimals = currencyDecimals(a.outputCurrency);
    const diff = parseAmount(b.netPayout, decimals) - parseAmount(a.netPayout, decimals);
    if (diff !== 0n) return diff > 0n ? 1 : -1;
    return (a.spreadBps ?? Number.MAX_SAFE_INTEGER) - (b.spreadBps ?? Number.MAX_SAFE_INTEGER);
  };
  return {
    live: supported.filter((q) => q.quoteType === 'live').sort(byNet),
    indicative: supported.filter((q) => q.quoteType === 'indicative').sort(byNet),
  };
}

/** True once the quote's expiry has passed. */
export function isQuoteExpired(quote: OffRampQuote, now: Date = new Date()): boolean {
  return new Date(quote.quoteExpiresAt).getTime() <= now.getTime();
}
