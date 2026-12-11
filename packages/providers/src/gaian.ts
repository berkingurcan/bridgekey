import { createHmac } from 'node:crypto';
import {
  evaluateEligibility,
  type EligibilityRequest,
  type EligibilityResult,
  type OffRampProvider,
  type OffRampQuote,
  type PayoutRequest,
  type PayoutResult,
  type PayoutStatus,
  type ProviderCapabilities,
  type QuoteRequest,
} from '@bridgekey/core';
import { NotImplementedError } from './errors.js';

export interface GaianConfig {
  apiUrl: string;
  apiKey: string;
  apiSecret: string;
}

export interface GaianRequestParts {
  timestamp: string;
  method: string;
  path: string;
  query: string;
  body: string;
}

/**
 * Gaian authenticates requests with an HMAC of a canonical message built from the timestamp, method,
 * path, query and body, keyed with the API secret and base64-encoded.
 *
 * TODO(day 1): confirm the exact field order, separator and header names in
 * https://developer.gaian.network/v2/introduction before relying on this.
 */
export function gaianSignature(secret: string, parts: GaianRequestParts, separator = '\n'): string {
  const canonical = [parts.timestamp, parts.method.toUpperCase(), parts.path, parts.query, parts.body].join(separator);
  return createHmac('sha256', secret).update(canonical).digest('base64');
}

export const gaianCaps: ProviderCapabilities = {
  providerId: 'gaian',
  displayName: 'Gaian',
  networks: ['stellar'],
  kycLevel: 'full',
  quoteType: 'live',
  lastVerified: '2026-12-10',
  source: 'Circle Alliance Directory; Stellar developer meeting 2026-06-25. TODO: confirm per-country rules in Gaian docs',
  coverage: [
    { country: 'VN', currencies: ['VND'], methods: ['bank_transfer', 'qr'], requiresResidence: false, requiresLocalBankAccount: true, acceptedIdTypes: ['passport', 'national_id'] },
    { country: 'PH', currencies: ['PHP'], methods: ['bank_transfer', 'qr'], requiresResidence: false, requiresLocalBankAccount: true, acceptedIdTypes: ['passport', 'national_id'] },
    { country: 'TH', currencies: ['THB'], methods: ['bank_transfer', 'qr'], requiresResidence: false, requiresLocalBankAccount: true, acceptedIdTypes: ['passport', 'national_id'] },
  ],
};

/**
 * Gaian adapter. Flow from Gaian's v2 API: get a quote, create the order, the wallet sends USDC on
 * Stellar to Gaian's settlement wallet, then BridgeKey notifies Gaian with the transaction hash.
 */
export class GaianProvider implements OffRampProvider {
  readonly id = 'gaian';

  constructor(private readonly config: GaianConfig) {}

  async getCapabilities(): Promise<ProviderCapabilities> {
    return gaianCaps;
  }

  async checkEligibility(request: EligibilityRequest): Promise<EligibilityResult> {
    return evaluateEligibility(gaianCaps, request);
  }

  async getQuote(_request: QuoteRequest): Promise<OffRampQuote> {
    void this.config;
    throw new NotImplementedError('Gaian getQuote (needs sandbox keys)');
  }

  async createPayout(_request: PayoutRequest): Promise<PayoutResult> {
    throw new NotImplementedError('Gaian createPayout');
  }

  async getTransactionStatus(_transactionId: string): Promise<PayoutStatus> {
    throw new NotImplementedError('Gaian getTransactionStatus');
  }
}
