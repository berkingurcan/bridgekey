import {
  evaluateEligibility,
  parseAmount,
  USDC_DECIMALS,
  type EligibilityRequest,
  type EligibilityResult,
  type OffRampProvider,
  type OffRampQuote,
  type PayoutRequest,
  type PayoutResult,
  type PayoutStatus,
  type ProviderCapabilities,
  type QuoteRequest,
  type SandboxLedger,
} from '@bridgekey/core';
import { StrKey } from '@stellar/stellar-sdk';
import { modelQuote, type IndicativeFeeModel, type ReferenceRate } from './indicative.js';

/**
 * TEST MONEY ONLY.
 *
 * A provider that behaves like a live one (quotes you can act on, an order with its own deposit
 * address, a payout that moves through every stage) without moving any real money. It lets the whole
 * flow be clicked through before provider keys and a network are available. Every quote it returns
 * carries `sandbox: true`, and the UI labels it as test money.
 */
export const sandboxCaps: ProviderCapabilities = {
  providerId: 'sandbox',
  displayName: 'Sandbox (test money)',
  networks: ['stellar'],
  kycLevel: 'basic',
  quoteType: 'live',
  sandbox: true,
  lastVerified: '2026-12-10',
  source: 'BridgeKey sandbox; not a real provider',
  coverage: [
    { country: 'BR', currencies: ['BRL'], methods: ['pix'], requiresResidence: false, requiresLocalBankAccount: false, acceptedIdTypes: ['passport', 'national_id', 'residence_permit'] },
    { country: 'PH', currencies: ['PHP'], methods: ['bank_transfer', 'local_wallet'], requiresResidence: false, requiresLocalBankAccount: false, acceptedIdTypes: ['passport', 'national_id', 'residence_permit'] },
    { country: 'TH', currencies: ['THB'], methods: ['bank_transfer', 'qr'], requiresResidence: false, requiresLocalBankAccount: false, acceptedIdTypes: ['passport', 'national_id', 'residence_permit'] },
    { country: 'VN', currencies: ['VND'], methods: ['bank_transfer'], requiresResidence: false, requiresLocalBankAccount: false, acceptedIdTypes: ['passport', 'national_id', 'residence_permit'] },
  ],
};

/** Made-up prices for the sandbox. Not any provider's real fees. */
export const sandboxFees: IndicativeFeeModel = {
  percentFeeBps: 50,
  fixedFee: {},
  assumedSpreadBps: 40,
  estimatedArrival: 'about a minute (simulated)',
};

export interface SandboxTimeline {
  /** After the deposit lands: when the provider "sees" it, starts the payout, and finishes. */
  receivedAfterMs: number;
  payoutPendingAfterMs: number;
  completedAfterMs: number;
}

export const DEFAULT_SANDBOX_TIMELINE: SandboxTimeline = { receivedAfterMs: 1_500, payoutPendingAfterMs: 3_500, completedAfterMs: 7_000 };

export interface SandboxOrder {
  quote: OffRampQuote;
  depositAddress: string;
  amount: bigint;
}

export interface SandboxProviderSnapshot {
  orders: Array<[string, SandboxOrder]>;
  quoteCounter: number;
  orderCounter: number;
}

export class SandboxProvider implements OffRampProvider {
  readonly id = sandboxCaps.providerId;
  private readonly orders = new Map<string, SandboxOrder>();
  private quoteCounter = 0;
  private orderCounter = 0;

  constructor(
    private readonly ledger: SandboxLedger,
    private readonly referenceRate: ReferenceRate,
    private readonly now: () => Date = () => new Date(),
    private readonly timeline: SandboxTimeline = DEFAULT_SANDBOX_TIMELINE,
  ) {}

  async getCapabilities(): Promise<ProviderCapabilities> {
    return sandboxCaps;
  }

  snapshot(): SandboxProviderSnapshot {
    return { orders: [...this.orders], quoteCounter: this.quoteCounter, orderCounter: this.orderCounter };
  }

  restore(snapshot: SandboxProviderSnapshot): void {
    this.orders.clear();
    for (const [id, order] of snapshot.orders) this.orders.set(id, order);
    this.quoteCounter = snapshot.quoteCounter;
    this.orderCounter = snapshot.orderCounter;
  }

  async checkEligibility(request: EligibilityRequest): Promise<EligibilityResult> {
    return evaluateEligibility(sandboxCaps, request);
  }

  async getQuote(request: QuoteRequest): Promise<OffRampQuote> {
    const reference = await this.referenceRate(request.destination.currency);
    this.quoteCounter += 1;
    const expiresAt = new Date(this.now().getTime() + 10 * 60_000);
    return modelQuote(sandboxCaps, sandboxFees, reference, request, expiresAt, `sbx-quote-${this.quoteCounter}`);
  }

  /** Each order gets its own deposit address, so a deposit needs no memo to be matched to its order. */
  async createPayout(request: PayoutRequest): Promise<PayoutResult> {
    this.orderCounter += 1;
    const transactionId = `sbx-order-${this.orderCounter}`;
    const depositAddress = StrKey.encodeEd25519PublicKey(Buffer.from(globalThis.crypto.getRandomValues(new Uint8Array(32))));
    this.orders.set(transactionId, {
      quote: request.quote,
      depositAddress,
      amount: parseAmount(request.quote.inputAmount, USDC_DECIMALS),
    });
    return {
      providerId: this.id,
      transactionId,
      deposit: { address: depositAddress, amount: request.quote.inputAmount, asset: 'USDC', network: 'stellar' },
      status: { state: 'AWAITING_APPROVAL', updatedAt: this.now().toISOString(), detail: 'Waiting for the USDC deposit' },
    };
  }

  async getTransactionStatus(transactionId: string): Promise<PayoutStatus> {
    const order = this.orders.get(transactionId);
    if (!order) throw new Error(`Unknown sandbox order: ${transactionId}`);
    const updatedAt = this.now().toISOString();
    const deposits = this.ledger.depositsTo(order.depositAddress);
    const received = deposits.reduce((sum, d) => sum + d.amount, 0n);
    const first = deposits[0];
    if (!first) return { state: 'AWAITING_APPROVAL', updatedAt, detail: 'Waiting for the USDC deposit' };
    if (received < order.amount) return { state: 'CRYPTO_SENT', updatedAt, detail: 'Deposit is short of the quoted amount' };

    const elapsed = this.now().getTime() - first.at.getTime();
    if (elapsed >= this.timeline.completedAfterMs) return { state: 'COMPLETED', updatedAt, detail: 'Paid out (simulated)' };
    if (elapsed >= this.timeline.payoutPendingAfterMs) return { state: 'FIAT_PAYOUT_PENDING', updatedAt };
    if (elapsed >= this.timeline.receivedAfterMs) return { state: 'CRYPTO_RECEIVED', updatedAt };
    return { state: 'CRYPTO_SENT', updatedAt };
  }
}
