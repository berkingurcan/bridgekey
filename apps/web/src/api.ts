import type { EligibilityResult, OffRampQuote, PayoutStatus, QuoteRequest } from '@bridgekey/core';
import type { AllowanceJson } from '@bridgekey/pq/lite';

export interface QuoteOption {
  ref: string;
  providerName: string;
  quote: OffRampQuote;
}

export interface QuotesResponse {
  live: QuoteOption[];
  indicative: QuoteOption[];
  ineligible: EligibilityResult[];
  failures: Array<{ providerId: string; error: string }>;
}

export interface Config {
  walletMode: 'sandbox' | 'testnet' | 'mainnet' | 'none';
  sandbox: boolean;
  toleranceBps: number;
}

export interface WalletBalance {
  address: string;
  asset: string;
  balance: string;
  balanceMinor: string;
}

export interface Payout {
  id: string;
  status: PayoutStatus;
  history: PayoutStatus[];
  quote: OffRampQuote;
  deposit?: { address: string; amount: string; asset: string; network: string; memo?: string };
  txHash?: string;
}

export interface CashoutResponse {
  payout: Payout;
  approval: {
    summary: { receive: string; provider: string; arrives: string; sandbox: boolean };
    allowance: AllowanceJson;
    allowanceHash: string;
    messageHex: string;
    policyXdr: string;
  };
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
  get code(): string | undefined {
    return typeof this.body.code === 'string' ? this.body.code : undefined;
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, init);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError('BridgeKey is not reachable. Check your connection.', 0, {});
  }
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) throw new ApiError(typeof body.error === 'string' ? body.error : response.statusText, response.status, body);
  return body as T;
}

const post = <T>(path: string, body: unknown, signal?: AbortSignal) =>
  call<T>(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    ...(signal ? { signal } : {}),
  });

export const getConfig = () => call<Config>('/config');
export const getWalletBalance = (address: string) => call<WalletBalance>(`/wallet/${encodeURIComponent(address)}/balance`);
export const getQuotes = (request: QuoteRequest, signal?: AbortSignal) => post<QuotesResponse>('/quotes', request, signal);
export const cashout = (body: { quoteRef: string; wallet: string; beneficiary: Record<string, string>; idempotencyKey: string }) =>
  post<CashoutResponse>('/cashout', body);
export const approve = (payoutId: string, body: { signature: string; publicKey?: string }) =>
  post<Payout>(`/payouts/${payoutId}/approve`, body);
export const executePayout = (payoutId: string) => post<Payout>(`/payouts/${payoutId}/execute`, {});
export const getPayout = (payoutId: string) => call<Payout>(`/payouts/${payoutId}`);
export const getEvents = (after = 0) => call<{ events: Array<{ at: string; source: string; label: string; detail?: string; tone?: 'ok' | 'warn' | 'err' }>; next: number }>(`/events?after=${after}`);
