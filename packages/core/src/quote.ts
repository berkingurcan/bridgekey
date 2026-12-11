import { currencyDecimals, formatAmount, parseAmount, parseRate, USDC_DECIMALS } from './money.js';

/** Net payout = gross - fees, in the payout currency. Throws if fees exceed gross. */
export function netPayout(grossPayout: string, totalFees: string, currency: string): string {
  const decimals = currencyDecimals(currency);
  const net = parseAmount(grossPayout, decimals) - parseAmount(totalFees, decimals);
  if (net < 0n) throw new RangeError(`Fees ${totalFees} exceed gross payout ${grossPayout}`);
  return formatAmount(net, decimals);
}

/**
 * How much worse the provider's rate is than the reference rate, in basis points.
 * Positive means the user gets less than the reference. Rounded to the nearest basis point.
 */
export function spreadBps(providerRate: string, referenceRate: string): number {
  const provider = parseRate(providerRate);
  const reference = parseRate(referenceRate);
  if (reference === 0n) throw new RangeError('Reference rate is zero');
  const numerator = (reference - provider) * 10_000n;
  let bps = numerator / reference;
  const remainder = numerator % reference;
  const absRemainder = remainder < 0n ? -remainder : remainder;
  if (absRemainder * 2n >= reference) bps += numerator < 0n ? -1n : 1n;
  return Number(bps);
}

/**
 * Effective rate the user actually gets: net payout per 1 USDC sent, with `outDecimals` decimals.
 * Useful for comparing an all-in price against the reference rate.
 */
export function effectiveRate(inputAmountUsdc: string, netPayoutAmount: string, currency: string, outDecimals = 6): string {
  const input = parseAmount(inputAmountUsdc, USDC_DECIMALS);
  if (input === 0n) throw new RangeError('Input amount is zero');
  const net = parseAmount(netPayoutAmount, currencyDecimals(currency));
  // net / 10^cd  divided by  input / 10^7  ->  scaled to outDecimals
  const numerator = net * 10n ** BigInt(USDC_DECIMALS + outDecimals);
  const denominator = input * 10n ** BigInt(currencyDecimals(currency));
  return formatAmount(numerator / denominator, outDecimals);
}
