import { describe, expect, it } from 'vitest';
import type { QuoteRequest } from '@bridgekey/core';
import {
  capabilitiesFromSep24Info,
  endpointsFromToml,
  gaianSignature,
  IndicativeOnlyError,
  IndicativeProvider,
  mantecaCaps,
  placeholderFees,
  ProviderRegistry,
  rampCaps,
} from '../src/index.js';

const request: QuoteRequest = {
  user: { residenceCountry: 'BR', citizenship: 'BR', idTypes: ['national_id'], hasLocalBankAccount: true },
  destination: { country: 'BR', currency: 'BRL', method: 'pix' },
  inputAsset: 'USDC',
  inputNetwork: 'stellar',
  inputAmount: '500',
};

const fixedRate = async () => '5.500000';

describe('IndicativeProvider', () => {
  const manteca = new IndicativeProvider(mantecaCaps, placeholderFees, fixedRate);

  it('labels every quote as indicative and computes net payout in minor units', async () => {
    const quote = await manteca.getQuote(request);
    expect(quote.quoteType).toBe('indicative');
    // 500 USDC * 5.5 * (1 - 1% spread) = 2722.50 gross; 1.5% fee = 40.83
    expect(quote.grossPayout).toBe('2722.50');
    expect(quote.totalFees).toBe('40.83');
    expect(quote.netPayout).toBe('2681.67');
    expect(quote.eligibility.supported).toBe(true);
  });

  it('refuses to execute payouts', async () => {
    await expect(manteca.createPayout()).rejects.toBeInstanceOf(IndicativeOnlyError);
  });
});

describe('ProviderRegistry', () => {
  it('splits providers by eligibility, network first', async () => {
    const registry = new ProviderRegistry()
      .register(new IndicativeProvider(mantecaCaps, placeholderFees, fixedRate))
      .register(new IndicativeProvider(rampCaps, placeholderFees, fixedRate));
    const result = await registry.search(request);
    expect(result.eligible.map((c) => c.providerId)).toEqual(['manteca']);
    expect(result.ineligible[0]?.providerId).toBe('ramp');
    expect(result.ineligible[0]?.reasons[0]).toMatch(/Stellar/);
  });
});

describe('SEP helpers', () => {
  it('reads the endpoints BridgeKey needs from stellar.toml', () => {
    expect(
      endpointsFromToml({
        WEB_AUTH_ENDPOINT: 'https://a.example/auth',
        TRANSFER_SERVER_SEP0024: 'https://a.example/sep24',
        ANCHOR_QUOTE_SERVER: 'https://a.example/sep38',
      }),
    ).toEqual({
      webAuth: 'https://a.example/auth',
      transferServerSep24: 'https://a.example/sep24',
      quoteServer: 'https://a.example/sep38',
      signingKey: undefined,
    });
  });

  it('builds capabilities from SEP-24 info', () => {
    const caps = capabilitiesFromSep24Info('a.example', { withdraw: { USDC: { enabled: true, min_amount: 1, max_amount: 1000 } } }, []);
    expect(caps.networks).toEqual(['stellar']);
    expect(caps.maxAmountUsdc).toBe('1000');
  });
});

describe('gaianSignature', () => {
  it('is a deterministic base64 HMAC', () => {
    const parts = { timestamp: '1', method: 'post', path: '/v2/quotes', query: '', body: '{}' };
    expect(gaianSignature('secret', parts)).toBe(gaianSignature('secret', parts));
    expect(gaianSignature('secret', parts)).not.toBe(gaianSignature('other', parts));
  });
});
