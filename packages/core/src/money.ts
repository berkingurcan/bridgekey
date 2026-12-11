/**
 * Money is handled as bigint minor units. Floats never touch an amount.
 * Amounts cross API boundaries as decimal strings ("500", "12.50").
 */

export const USDC_DECIMALS = 7;

const ZERO_DECIMAL_CURRENCIES = new Set(['VND', 'JPY', 'KRW', 'CLP', 'PYG', 'IDR']);

/** Minor-unit decimals for a fiat currency (ISO 4217). */
export function currencyDecimals(code: string): number {
  return ZERO_DECIMAL_CURRENCIES.has(code.toUpperCase()) ? 0 : 2;
}

const DECIMAL = /^(\d+)(?:\.(\d+))?$/;

/** "12.5" with 2 decimals -> 1250n. Rejects negatives, exponents and too many decimals. */
export function parseAmount(value: string, decimals: number): bigint {
  const match = DECIMAL.exec(value.trim());
  if (!match) throw new RangeError(`Not a decimal amount: "${value}"`);
  const whole = match[1] ?? '0';
  const fraction = match[2] ?? '';
  if (fraction.length > decimals) {
    throw new RangeError(`"${value}" has more than ${decimals} decimals`);
  }
  return BigInt(whole + fraction.padEnd(decimals, '0'));
}

/** 1250n with 2 decimals -> "12.50". */
export function formatAmount(value: bigint, decimals: number): string {
  const negative = value < 0n;
  const digits = (negative ? -value : value).toString().padStart(decimals + 1, '0');
  const whole = digits.slice(0, digits.length - decimals);
  const fraction = digits.slice(digits.length - decimals);
  const body = decimals === 0 ? whole : `${whole}.${fraction}`;
  return negative ? `-${body}` : body;
}

/** Parses a rate (any number of decimals) to a fixed-point bigint with `scale` decimals, truncating the rest. */
export function parseRate(value: string, scale = 18): bigint {
  const match = DECIMAL.exec(value.trim());
  if (!match) throw new RangeError(`Not a decimal rate: "${value}"`);
  const whole = match[1] ?? '0';
  const fraction = (match[2] ?? '').slice(0, scale).padEnd(scale, '0');
  return BigInt(whole + fraction);
}
