import { scValToNative } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { invertPrice, otherAsset } from '../src/index.js';

describe('reflector helpers', () => {
  it('inverts a USD price into units per USD', () => {
    // 1 BRL = 0.18 USD at 14 decimals  ->  5.555555 BRL per USD
    expect(invertPrice(18_000_000_000_000n, 14)).toBe('5.555555');
    // 1 PHP = 0.017 USD  ->  58.823529 PHP per USD
    expect(invertPrice(1_700_000_000_000n, 14)).toBe('58.823529');
  });

  it('rejects non-positive prices', () => {
    expect(() => invertPrice(0n, 14)).toThrow();
  });

  it('encodes fiat codes as Other(Symbol)', () => {
    expect(scValToNative(otherAsset('BRL'))).toEqual(['Other', 'BRL']);
  });
});
