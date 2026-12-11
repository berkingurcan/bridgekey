import type { ProviderCapabilities } from '@bridgekey/core';
import type { IndicativeFeeModel } from './indicative.js';

/**
 * Coverage data for providers we only show as estimates.
 *
 * Every entry has `lastVerified` and `source`. Coverage below follows the providers' published pages
 * as summarised in the BridgeKey research (December 2026). Re-check before the demo.
 *
 * FEE MODELS ARE PLACEHOLDERS. They are not these providers' real prices. Replace them with
 * published fees, or keep them clearly labelled as assumptions in the UI.
 */

export const moonpayCaps: ProviderCapabilities = {
  providerId: 'moonpay',
  displayName: 'MoonPay',
  networks: ['ethereum', 'polygon', 'solana', 'base'], // Stellar USDC support not confirmed: excluded until verified
  kycLevel: 'full',
  quoteType: 'indicative',
  lastVerified: '2026-12-10',
  source: 'MoonPay USDC sell page (research summary); Stellar network support unverified',
  coverage: [
    {
      country: 'BR',
      currencies: ['BRL'],
      methods: ['card'],
      requiresResidence: true,
      requiresLocalBankAccount: false,
      acceptedIdTypes: ['passport', 'national_id'],
    },
    {
      country: 'TH',
      currencies: ['THB'],
      methods: ['card'],
      requiresResidence: true,
      requiresLocalBankAccount: false,
      acceptedIdTypes: ['passport', 'national_id'],
    },
  ],
};

export const rampCaps: ProviderCapabilities = {
  providerId: 'ramp',
  displayName: 'Ramp Network',
  networks: ['ethereum', 'polygon', 'solana', 'base'], // network support varies by country; Stellar unverified
  kycLevel: 'full',
  quoteType: 'indicative',
  lastVerified: '2026-12-10',
  source: 'Ramp supported countries (research summary)',
  coverage: [
    {
      country: 'BR',
      currencies: ['BRL'],
      methods: ['pix'],
      requiresResidence: true,
      requiresLocalBankAccount: true,
      acceptedIdTypes: ['passport', 'national_id'],
    },
    {
      country: 'PH',
      currencies: ['PHP'],
      methods: ['bank_transfer'],
      requiresResidence: true,
      requiresLocalBankAccount: true,
      acceptedIdTypes: ['passport', 'national_id'],
    },
  ],
};

/** PLACEHOLDER fee model, see the note at the top of this file. */
export const placeholderFees: IndicativeFeeModel = {
  percentFeeBps: 150,
  fixedFee: {},
  assumedSpreadBps: 100,
  estimatedArrival: 'unknown (estimate)',
};
