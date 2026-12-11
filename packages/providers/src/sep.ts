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
import { StellarToml } from '@stellar/stellar-sdk';
import { NotImplementedError } from './errors.js';

/** The parts of an anchor's stellar.toml (SEP-1) BridgeKey needs. */
export interface AnchorEndpoints {
  webAuth?: string;
  transferServerSep24?: string;
  quoteServer?: string;
  signingKey?: string;
}

export function endpointsFromToml(toml: Record<string, unknown>): AnchorEndpoints {
  const str = (key: string): string | undefined => (typeof toml[key] === 'string' ? (toml[key] as string) : undefined);
  return {
    webAuth: str('WEB_AUTH_ENDPOINT'),
    transferServerSep24: str('TRANSFER_SERVER_SEP0024'),
    quoteServer: str('ANCHOR_QUOTE_SERVER'),
    signingKey: str('SIGNING_KEY'),
  };
}

/** SEP-24 `GET /info` response, reduced to what we read. */
export interface Sep24Info {
  withdraw?: Record<string, { enabled?: boolean; min_amount?: number; max_amount?: number }>;
}

/** Turns an anchor's SEP-24 info into capabilities. Country coverage comes from config: SEP-24 does not publish it. */
export function capabilitiesFromSep24Info(
  domain: string,
  info: Sep24Info,
  coverage: ProviderCapabilities['coverage'],
): ProviderCapabilities {
  const usdc = info.withdraw?.['USDC'];
  const caps: ProviderCapabilities = {
    providerId: `sep:${domain}`,
    displayName: `Stellar anchor ${domain}`,
    networks: usdc?.enabled ? ['stellar'] : [],
    coverage,
    kycLevel: 'full',
    quoteType: 'live',
    lastVerified: new Date().toISOString().slice(0, 10),
    source: `https://${domain}/.well-known/stellar.toml`,
  };
  if (usdc?.min_amount !== undefined) caps.minAmountUsdc = String(usdc.min_amount);
  if (usdc?.max_amount !== undefined) caps.maxAmountUsdc = String(usdc.max_amount);
  return caps;
}

export interface SepAnchorConfig {
  /** e.g. testanchor.stellar.org */
  domain: string;
  /** Payout countries this anchor serves (SEP-24 does not say). */
  coverage: ProviderCapabilities['coverage'];
}

/**
 * Standard Stellar anchor adapter: SEP-1 discovery, SEP-10 auth, SEP-38 quotes, SEP-24 withdrawal.
 *
 * Open questions for day 1 (see docs/PLAN.md):
 * - SEP-10 authenticates a G... account. The Sumback wallet is a contract (C...). Authenticate as
 *   the owner and send the USDC from the wallet, or check whether the anchor supports SEP-45.
 * - SEP-24 withdrawals are matched by memo. Confirm the wallet can send a payment the anchor can match.
 */
export class SepAnchorProvider implements OffRampProvider {
  readonly id: string;
  private endpoints?: AnchorEndpoints;
  private caps?: ProviderCapabilities;

  constructor(private readonly config: SepAnchorConfig) {
    this.id = `sep:${config.domain}`;
  }

  async getCapabilities(): Promise<ProviderCapabilities> {
    if (this.caps) return this.caps;
    const endpoints = await this.discover();
    if (!endpoints.transferServerSep24) throw new Error(`${this.config.domain} has no SEP-24 transfer server`);
    const response = await fetch(`${endpoints.transferServerSep24}/info`);
    if (!response.ok) throw new Error(`SEP-24 info failed: ${response.status}`);
    this.caps = capabilitiesFromSep24Info(this.config.domain, (await response.json()) as Sep24Info, this.config.coverage);
    return this.caps;
  }

  async checkEligibility(request: EligibilityRequest): Promise<EligibilityResult> {
    return evaluateEligibility(await this.getCapabilities(), request);
  }

  async getQuote(_request: QuoteRequest): Promise<OffRampQuote> {
    // TODO: GET {ANCHOR_QUOTE_SERVER}/price?sell_asset=stellar:USDC:<issuer>&buy_asset=iso4217:<CUR>&sell_amount=<amt>&context=sep24
    throw new NotImplementedError(`SEP-38 quote for ${this.config.domain}`);
  }

  async createPayout(_request: PayoutRequest): Promise<PayoutResult> {
    // TODO: SEP-10 auth, then POST {TRANSFER_SERVER_SEP0024}/transactions/withdraw/interactive
    throw new NotImplementedError(`SEP-24 withdrawal for ${this.config.domain}`);
  }

  async getTransactionStatus(_transactionId: string): Promise<PayoutStatus> {
    // TODO: GET {TRANSFER_SERVER_SEP0024}/transaction?id=<id>
    throw new NotImplementedError(`SEP-24 status for ${this.config.domain}`);
  }

  private async discover(): Promise<AnchorEndpoints> {
    this.endpoints ??= endpointsFromToml(
      (await StellarToml.Resolver.resolve(this.config.domain)) as unknown as Record<string, unknown>,
    );
    return this.endpoints;
  }
}
