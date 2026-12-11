import type { ProviderCapabilities } from '@bridgekey/core';

/**
 * Manteca: partner-onboarded API (LatAm). Until access is granted it is shown as indicative,
 * using IndicativeProvider with these capabilities. Swap in a live adapter when keys arrive.
 */
export const mantecaCaps: ProviderCapabilities = {
  providerId: 'manteca',
  displayName: 'Manteca',
  networks: ['stellar'], // listed in Manteca's docs per the research; confirm with Manteca
  kycLevel: 'full',
  quoteType: 'indicative',
  lastVerified: '2026-12-10',
  source: 'Manteca docs (research summary); Circle Alliance Directory',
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
