import type { DepositInstructions, OffRampQuote, PayoutRecord, QuoteRequest } from '@bridgekey/core';
import type { Allowance } from '@bridgekey/pq';
import type { SumbackPolicy } from '@bridgekey/wallet';

export interface StoredQuote {
  ref: string;
  quote: OffRampQuote;
  /** What was asked, so an expired quote can be refreshed without asking the user again. */
  request: QuoteRequest;
}

export interface StoredPayout {
  record: PayoutRecord;
  quote: OffRampQuote;
  beneficiary: Record<string, string>;
  providerTransactionId?: string;
  deposit?: DepositInstructions;
  interactiveUrl?: string;
  allowance?: Allowance;
  allowanceHash?: string;
  policy?: SumbackPolicy;
  policyHash?: string;
  txHash?: string;
}

export interface FlowEvent {
  at: string;
  source: 'api' | 'agent' | 'system';
  label: string;
  detail?: string;
  tone?: 'ok' | 'warn' | 'err';
}

/** Plain data only (bigints, bytes, Dates are fine), so it survives structured clone and Durable Object storage. */
export interface StoreSnapshot {
  quotes: StoredQuote[];
  payouts: StoredPayout[];
  events?: FlowEvent[];
}

/** Quotes are only needed until shortly after they expire. */
const QUOTE_RETENTION_MS = 60 * 60_000;

/**
 * In-memory storage for the hackathon. Swap for SQLite or Postgres behind the same methods.
 * Payouts are keyed by id and by idempotency key, so the same key never creates a second payout.
 */
export class MemoryStore {
  private readonly quotes = new Map<string, StoredQuote>();
  private readonly payouts = new Map<string, StoredPayout>();
  private readonly byIdempotencyKey = new Map<string, string>();
  private events: FlowEvent[] = [];

  saveQuote(quote: OffRampQuote, request: QuoteRequest): StoredQuote {
    const stored = { ref: crypto.randomUUID(), quote, request };
    this.quotes.set(stored.ref, stored);
    return stored;
  }

  quote(ref: string): StoredQuote | undefined {
    return this.quotes.get(ref);
  }

  payoutByIdempotencyKey(key: string): StoredPayout | undefined {
    const id = this.byIdempotencyKey.get(key);
    return id ? this.payouts.get(id) : undefined;
  }

  savePayout(payout: StoredPayout): StoredPayout {
    this.payouts.set(payout.record.id, payout);
    this.byIdempotencyKey.set(payout.record.idempotencyKey, payout.record.id);
    return payout;
  }

  payout(id: string): StoredPayout | undefined {
    return this.payouts.get(id);
  }

  log(event: Omit<FlowEvent, 'at'>): FlowEvent {
    const full: FlowEvent = { at: new Date().toISOString(), ...event };
    this.events.push(full);
    if (this.events.length > 200) this.events = this.events.slice(-200);
    return full;
  }

  listEvents(after = 0): { events: FlowEvent[]; next: number } {
    return { events: this.events.slice(after), next: this.events.length };
  }

  /** Drops quotes that expired more than an hour ago, so memory and snapshots stay small. */
  prune(now: Date): void {
    for (const [ref, stored] of this.quotes) {
      if (new Date(stored.quote.quoteExpiresAt).getTime() < now.getTime() - QUOTE_RETENTION_MS) this.quotes.delete(ref);
    }
  }

  snapshot(now: Date = new Date()): StoreSnapshot {
    this.prune(now);
    return { quotes: [...this.quotes.values()], payouts: [...this.payouts.values()], events: this.events.slice(-200) };
  }

  restore(snapshot: StoreSnapshot): void {
    this.quotes.clear();
    this.payouts.clear();
    this.byIdempotencyKey.clear();
    this.events = snapshot.events ?? [];
    for (const quote of snapshot.quotes) this.quotes.set(quote.ref, quote);
    for (const payout of snapshot.payouts) this.savePayout(payout);
  }
}
