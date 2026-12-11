import { describe, expect, it } from 'vitest';
import { evaluateEligibility, type EligibilityRequest, type ProviderCapabilities } from '../src/index.js';

const caps: ProviderCapabilities = {
  providerId: 'example',
  displayName: 'Example Ramp',
  networks: ['stellar'],
  kycLevel: 'full',
  quoteType: 'live',
  minAmountUsdc: '10',
  maxAmountUsdc: '2500',
  lastVerified: '2026-12-10',
  source: 'test fixture',
  coverage: [
    {
      country: 'BR',
      currencies: ['BRL'],
      methods: ['pix'],
      requiresResidence: true,
      requiresLocalBankAccount: true,
      acceptedIdTypes: ['passport', 'national_id'],
    },
  ],
};

const base: EligibilityRequest = {
  user: { residenceCountry: 'BR', citizenship: 'TR', idTypes: ['passport'], hasLocalBankAccount: true },
  destination: { country: 'BR', currency: 'BRL', method: 'pix' },
  inputNetwork: 'stellar',
  inputAmount: '500',
};

describe('evaluateEligibility', () => {
  it('accepts a Turkish citizen living in Brazil with a passport and a local account', () => {
    expect(evaluateEligibility(caps, base)).toEqual({ providerId: 'example', eligible: true, reasons: [] });
  });

  it('filters by network before anything else', () => {
    const result = evaluateEligibility(caps, { ...base, inputNetwork: 'ethereum' });
    expect(result.eligible).toBe(false);
    expect(result.reasons[0]).toMatch(/does not accept USDC on Ethereum/);
  });

  it('explains every failed rule', () => {
    const result = evaluateEligibility(caps, {
      ...base,
      user: { residenceCountry: 'TR', citizenship: 'TR', idTypes: ['drivers_license'], hasLocalBankAccount: false },
      inputAmount: '5',
    });
    expect(result.eligible).toBe(false);
    expect(result.reasons).toHaveLength(4); // residence, bank account, ID, minimum
  });

  it('respects citizenship blocklists', () => {
    const blocked: ProviderCapabilities = {
      ...caps,
      coverage: [{ ...caps.coverage[0]!, blockedCitizenships: ['TR'] }],
    };
    expect(evaluateEligibility(blocked, base).eligible).toBe(false);
  });
});
