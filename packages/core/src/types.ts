/** Blockchain network a USDC balance sits on. BridgeKey only executes on `stellar`. */
export type Network = 'stellar' | 'ethereum' | 'polygon' | 'solana' | 'base' | 'other';

export type PayoutMethod = 'pix' | 'bank_transfer' | 'card' | 'local_wallet' | 'cash' | 'qr';

/** `live` comes from a provider API call; `indicative` is a stored estimate. Never display them as the same thing. */
export type QuoteType = 'live' | 'indicative';

export type KycLevel = 'none' | 'basic' | 'full';

export type IdType = 'passport' | 'national_id' | 'residence_permit' | 'drivers_license';

/** Who the user is, as far as provider eligibility is concerned. Country codes are ISO 3166-1 alpha-2. */
export interface UserProfile {
  /** Where the user lives. */
  residenceCountry: string;
  citizenship: string;
  idTypes: IdType[];
  hasLocalBankAccount: boolean;
}

/** Where the money should land. */
export interface Destination {
  country: string;
  /** ISO 4217, e.g. BRL. */
  currency: string;
  method: PayoutMethod;
}

export interface EligibilityRequest {
  user: UserProfile;
  destination: Destination;
  inputNetwork: Network;
  /** Decimal string in USDC, e.g. "500" or "12.5". */
  inputAmount: string;
}

export interface QuoteRequest extends EligibilityRequest {
  inputAsset: 'USDC';
}

/** What a provider supports in one payout country. */
export interface CountryCoverage {
  country: string;
  currencies: string[];
  methods: PayoutMethod[];
  /** Citizenships the provider accepts here. Omit for "any". */
  acceptedCitizenships?: string[];
  blockedCitizenships?: string[];
  /** Must the user live in this country? */
  requiresResidence: boolean;
  requiresLocalBankAccount: boolean;
  acceptedIdTypes: IdType[];
}

export interface ProviderCapabilities {
  providerId: string;
  displayName: string;
  networks: Network[];
  coverage: CountryCoverage[];
  kycLevel: KycLevel;
  /** What this adapter can return today. */
  quoteType: QuoteType;
  minAmountUsdc?: string;
  maxAmountUsdc?: string;
  /** ISO date the coverage data was last checked against the provider's docs. */
  lastVerified: string;
  /** Where the coverage data comes from. */
  source: string;
  /** Test money only: quotes and payouts are simulated. The UI must say so. */
  sandbox?: boolean;
}

export interface EligibilityResult {
  providerId: string;
  eligible: boolean;
  /** Plain-language reasons the user is not eligible. Empty when eligible. */
  reasons: string[];
}

export interface OffRampQuote {
  providerId: string;
  /** The provider's own quote id, when it has one. */
  providerQuoteId?: string;
  inputAsset: 'USDC';
  inputNetwork: Network;
  inputAmount: string;

  outputCurrency: string;
  grossPayout: string;
  totalFees: string;
  netPayout: string;
  /** Provider's rate: units of outputCurrency per 1 USDC. */
  exchangeRate: string;
  /** Reference rate from Reflector, same units. */
  referenceRate?: string;
  /** How much worse the provider's rate is than the reference, in basis points. */
  spreadBps?: number;

  payoutMethod: PayoutMethod;
  /** Human-readable estimate, e.g. "minutes" or "1-2 business days". */
  estimatedArrival: string;
  /** ISO timestamp. */
  quoteExpiresAt: string;

  eligibility: {
    supported: boolean;
    passportSupported: boolean;
    localBankRequired: boolean;
    kycLevel: KycLevel;
  };

  quoteType: QuoteType;
  /** Test money only. Copied from the provider's capabilities; the UI must say so. */
  sandbox?: boolean;
}

export interface DepositInstructions {
  /** Stellar address that receives the USDC. */
  address: string;
  memo?: string;
  memoType?: 'text' | 'id' | 'hash';
  amount: string;
  asset: 'USDC';
  network: Network;
}

/**
 * Creates the payout order with the provider. This comes before the owner's approval: the provider's
 * deposit address and memo are only known once the order exists, and the allowance names them.
 */
export interface PayoutRequest {
  quote: OffRampQuote;
  /** Provider-specific payout details (Pix key, bank account, ...). */
  beneficiary: Record<string, string>;
  idempotencyKey: string;
}

export interface PayoutResult {
  providerId: string;
  transactionId: string;
  deposit: DepositInstructions;
  status: PayoutStatus;
  /** Provider-hosted page for KYC or confirmation (SEP-24 interactive flow, hosted KYC). */
  interactiveUrl?: string;
}

export const PAYOUT_STATES = [
  'CREATED',
  'ELIGIBILITY_CHECK',
  'QUOTE_RECEIVED',
  'AWAITING_APPROVAL',
  'ALLOWANCE_ACTIVE',
  'CRYPTO_SENT',
  'CRYPTO_RECEIVED',
  'FIAT_PAYOUT_PENDING',
  'COMPLETED',
  'KYC_REJECTED',
  'QUOTE_EXPIRED',
  'POLICY_REFUSED',
  'CRYPTO_NOT_RECEIVED',
  'PAYOUT_FAILED',
  'REFUND_PENDING',
  'REFUNDED',
] as const;

export type PayoutState = (typeof PAYOUT_STATES)[number];

export interface PayoutStatus {
  state: PayoutState;
  /** ISO timestamp. */
  updatedAt: string;
  detail?: string;
}

/** Every provider integration implements this. Adding a provider means adding an adapter. */
export interface OffRampProvider {
  readonly id: string;
  getCapabilities(): Promise<ProviderCapabilities>;
  checkEligibility(request: EligibilityRequest): Promise<EligibilityResult>;
  getQuote(request: QuoteRequest): Promise<OffRampQuote>;
  createPayout(request: PayoutRequest): Promise<PayoutResult>;
  getTransactionStatus(transactionId: string): Promise<PayoutStatus>;
}
