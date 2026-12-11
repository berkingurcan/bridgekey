import { describe, expect, it } from 'vitest';
import { currencyDecimals, formatAmount, parseAmount, parseRate } from '../src/index.js';

describe('money', () => {
  it('parses and formats decimal amounts without floats', () => {
    expect(parseAmount('12.5', 2)).toBe(1250n);
    expect(parseAmount('500', 7)).toBe(5_000_000_000n);
    expect(formatAmount(1250n, 2)).toBe('12.50');
    expect(formatAmount(5n, 2)).toBe('0.05');
    expect(formatAmount(1234n, 0)).toBe('1234');
  });

  it('rejects bad input', () => {
    expect(() => parseAmount('-1', 2)).toThrow();
    expect(() => parseAmount('1e3', 2)).toThrow();
    expect(() => parseAmount('1.234', 2)).toThrow(/more than 2 decimals/);
  });

  it('knows zero-decimal currencies', () => {
    expect(currencyDecimals('VND')).toBe(0);
    expect(currencyDecimals('BRL')).toBe(2);
  });

  it('parses rates to fixed point, truncating', () => {
    expect(parseRate('5.1', 2)).toBe(510n);
    expect(parseRate('5.129', 2)).toBe(512n);
  });
});
