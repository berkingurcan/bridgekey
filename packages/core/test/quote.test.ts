import { describe, expect, it } from 'vitest';
import { effectiveRate, netPayout, spreadBps } from '../src/index.js';

describe('quote maths', () => {
  it('computes net payout in the payout currency', () => {
    expect(netPayout('2750.00', '27.50', 'BRL')).toBe('2722.50');
    expect(netPayout('13000000', '65000', 'VND')).toBe('12935000');
    expect(() => netPayout('10', '11', 'BRL')).toThrow(/exceed/);
  });

  it('measures spread against the reference rate in basis points', () => {
    expect(spreadBps('5.4450', '5.5000')).toBe(100); // 1% worse
    expect(spreadBps('5.5000', '5.5000')).toBe(0);
    expect(spreadBps('5.5055', '5.5000')).toBe(-10); // better than reference
  });

  it('computes the effective all-in rate', () => {
    expect(effectiveRate('500', '2722.50', 'BRL')).toBe('5.445000');
  });
});
