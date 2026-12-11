import {
  currencyDecimals,
  evaluateEligibility,
  formatAmount,
  netPayout,
  parseAmount,
  parseRate,
  USDC_DECIMALS,
  type EligibilityRequest,
  type EligibilityResult,
  type OffRampProvider,
  type OffRampQuote,
  type PayoutResult,
  type PayoutStatus,
  type ProviderCapabilities,
  type QuoteRequest,
} from '@bridgekey/core';
import { IndicativeOnlyError } from './errors.js';

export interface IndicativeFeeModel {
  /** Percentage fee in basis points, taken from the gross payout. */
  percentFeeBps: number;
  /** Fixed fee in payout-currency units, per currency. */
  fixedFee: Record<string, string>;
  /** How much worse than the reference rate the provider's rate is assumed to be, in basis points. */
  assumedSpreadBps: number;
  estimatedArrival: string;
}

/** Supplies the reference rate (units of currency per 1 USD). In the app this is Reflector. */
export type ReferenceRate = (currency: string) => Promise<string>;

/**
 * Prices a quote from a fee model and a reference rate, in bigint minor units.
 * The quote type and sandbox flag come from the capabilities.
 */
export function modelQuote(
  caps: ProviderCapabilities,
  fees: IndicativeFeeModel,
  reference: string,
  request: QuoteRequest,
  expiresAt: Date,
  providerQuoteId?: string,
): OffRampQuote {
  const { currency, method } = request.destination;
  const decimals = currencyDecimals(currency);
  const eligibility = evaluateEligibility(caps, request);

  const RATE_SCALE = 18;
  const referenceFixed = parseRate(reference, RATE_SCALE);
  const providerFixed = (referenceFixed * BigInt(10_000 - fees.assumedSpreadBps)) / 10_000n;

  const amount = parseAmount(request.inputAmount, USDC_DECIMALS);
  // gross (minor units) = amount / 10^7 * rate / 10^18 * 10^decimals
  const gross = (amount * providerFixed * 10n ** BigInt(decimals)) / 10n ** BigInt(USDC_DECIMALS + RATE_SCALE);
  const percentFee = (gross * BigInt(fees.percentFeeBps)) / 10_000n;
  const fixedFee = parseAmount(fees.fixedFee[currency] ?? '0', decimals);
  const totalFees = percentFee + fixedFee;

  const grossPayout = formatAmount(gross, decimals);
  const totalFeesText = formatAmount(totalFees > gross ? gross : totalFees, decimals);
  const coverage = caps.coverage.find((c) => c.country === request.destination.country);

  return {
    providerId: caps.providerId,
    ...(providerQuoteId ? { providerQuoteId } : {}),
    inputAsset: 'USDC',
    inputNetwork: request.inputNetwork,
    inputAmount: request.inputAmount,
    outputCurrency: currency,
    grossPayout,
    totalFees: totalFeesText,
    netPayout: netPayout(grossPayout, totalFeesText, currency),
    exchangeRate: formatAmount(providerFixed / 10n ** BigInt(RATE_SCALE - 6), 6),
    referenceRate: reference,
    spreadBps: fees.assumedSpreadBps,
    payoutMethod: method,
    estimatedArrival: fees.estimatedArrival,
    quoteExpiresAt: expiresAt.toISOString(),
    eligibility: {
      supported: eligibility.eligible,
      passportSupported: coverage?.acceptedIdTypes.includes('passport') ?? false,
      localBankRequired: coverage?.requiresLocalBankAccount ?? false,
      kycLevel: caps.kycLevel,
    },
    quoteType: caps.quoteType,
    ...(caps.sandbox ? { sandbox: true } : {}),
  };
}

/**
 * A provider we cannot call yet. Quotes are estimates from a stored fee model, always labelled
 * `indicative`, and payouts are refused.
 */
export class IndicativeProvider implements OffRampProvider {
  readonly id: string;

  constructor(
    private readonly caps: ProviderCapabilities,
    private readonly fees: IndicativeFeeModel,
    private readonly referenceRate: ReferenceRate,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.id = caps.providerId;
  }

  async getCapabilities(): Promise<ProviderCapabilities> {
    return this.caps;
  }

  async checkEligibility(request: EligibilityRequest): Promise<EligibilityResult> {
    return evaluateEligibility(this.caps, request);
  }

  async getQuote(request: QuoteRequest): Promise<OffRampQuote> {
    const reference = await this.referenceRate(request.destination.currency);
    return modelQuote(this.caps, this.fees, reference, request, new Date(this.now().getTime() + 5 * 60_000));
  }

  async createPayout(): Promise<PayoutResult> {
    throw new IndicativeOnlyError(this.id);
  }

  async getTransactionStatus(): Promise<PayoutStatus> {
    throw new IndicativeOnlyError(this.id);
  }
}
