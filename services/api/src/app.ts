import {
  advanceTo,
  createPayoutRecord,
  currencyDecimals,
  formatAmount,
  InvalidTransitionError,
  isQuoteExpired,
  parseAmount,
  rankQuotes,
  spreadBps,
  transition,
  USDC_DECIMALS,
  type EligibilityRequest,
  type OffRampQuote,
  type PayoutState,
  type QuoteRequest,
} from '@bridgekey/core';
import {
  ALLOWANCE_CONTEXT,
  ALLOWANCE_VERSION,
  allowanceHash,
  allowanceMessage,
  quoteIdHash,
  toHex,
  type Allowance,
} from '@bridgekey/pq';
import { hexToBytes } from '@bridgekey/pq/lite';
import { IndicativeOnlyError, NotImplementedError, type ProviderRegistry } from '@bridgekey/providers';
import type { FxSource } from '@bridgekey/reflector';
import {
  ApprovalError,
  buildSumbackPolicy,
  policyToScVal,
  type ServiceAgent,
  type SumbackPolicy,
  type WalletGateway,
} from '@bridgekey/wallet';
import { Hono } from 'hono';
import { MemoryStore, type StoredPayout, type StoredQuote } from './store.js';

export interface AppDeps {
  providers: ProviderRegistry;
  store?: MemoryStore;
  /** Reference FX (Reflector). Optional: without it, spreads are not shown for live quotes. */
  fx?: FxSource;
  /** Policy wallet: Sumback on a network, or SandboxWallet for test money. */
  wallet?: WalletGateway;
  /** BridgeKey's service agent in Sumback. Every per-payout policy names it. */
  serviceAgent?: ServiceAgent;
  /** USDC Stellar Asset Contract on the network in use, C... */
  usdcAsset?: string;
  /** How far the payout may fall below the quote before it needs a new approval. Default 100 = 1%. */
  toleranceBps?: number;
  /** Where the owner approves, e.g. http://localhost:5173 */
  webUrl?: string;
  now?: () => Date;
}

const DEFAULT_TOLERANCE_BPS = 100;
const IN_FLIGHT: readonly PayoutState[] = ['CRYPTO_SENT', 'CRYPTO_RECEIVED', 'FIAT_PAYOUT_PENDING'];

/** Turns bigints into decimal strings and bytes into hex, recursively, so a value can go through JSON. */
function jsonSafe(value: unknown): unknown {
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Uint8Array) return toHex(value);
  if (Array.isArray(value)) return value.map(jsonSafe);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, jsonSafe(v)]));
  }
  return value;
}

const fromHex = hexToBytes;

/** Unique enough per millisecond: time in ms × 1000 plus a random 0–999. Web Crypto, so it runs on Node and Workers. */
const freshNonce = (now: Date) => BigInt(now.getTime()) * 1000n + BigInt(crypto.getRandomValues(new Uint16Array(1))[0]! % 1000);

/** Least the user accepts: the quoted net payout minus the tolerance, rounded down to a minor unit. */
export function minimumPayout(quote: OffRampQuote, toleranceBps: number): bigint {
  const net = parseAmount(quote.netPayout, currencyDecimals(quote.outputCurrency));
  return (net * BigInt(10_000 - toleranceBps)) / 10_000n;
}

/** 403 when the wallet refused the payment, else 200. */
const refusedOr200 = (p: StoredPayout) => ((p.record.status.state as PayoutState) === 'POLICY_REFUSED' ? 403 : 200);

function serializePayout(p: StoredPayout) {
  return {
    id: p.record.id,
    status: p.record.status,
    history: p.record.history,
    quote: p.quote,
    deposit: p.deposit,
    interactiveUrl: p.interactiveUrl,
    allowanceHash: p.allowanceHash,
    policyHash: p.policyHash,
    txHash: p.txHash,
  };
}

/** Everything the owner's device needs to approve in one prompt, plus the terms in plain numbers. */
function approvalPayload(p: StoredPayout, providerName: string) {
  const allowance = p.allowance!;
  const policy = p.policy!;
  const decimals = currencyDecimals(allowance.payoutCurrency);
  return {
    summary: {
      send: formatAmount(allowance.maxAmount, USDC_DECIMALS).replace(/\.?0+$/, ''),
      sendAsset: 'USDC',
      receive: p.quote.netPayout,
      atLeast: formatAmount(allowance.minNetPayout, decimals),
      currency: allowance.payoutCurrency,
      provider: providerName,
      arrives: p.quote.estimatedArrival,
      expiresAt: new Date(Number(allowance.expiresAt) * 1000).toISOString(),
      sandbox: p.quote.sandbox === true,
    },
    allowance: jsonSafe(allowance),
    allowanceHash: toHex(allowanceHash(allowance)),
    messageHex: toHex(allowanceMessage(allowance)),
    contextHex: toHex(ALLOWANCE_CONTEXT),
    policy: jsonSafe(policy),
    /** The policy as the Soroban ScVal `approve_and_grant` takes, base64 XDR. */
    policyXdr: policyToScVal(policy).toXDR('base64'),
  };
}

export function createApp(deps: AppDeps): Hono {
  const store = deps.store ?? new MemoryStore();
  const now = deps.now ?? (() => new Date());
  const nowSeconds = () => BigInt(Math.floor(now().getTime() / 1000));
  const toleranceBps = deps.toleranceBps ?? DEFAULT_TOLERANCE_BPS;
  const app = new Hono();

  app.onError((error, c) => {
    if (error instanceof InvalidTransitionError) return c.json({ error: error.message }, 409);
    if (error instanceof IndicativeOnlyError) return c.json({ error: error.message }, 409);
    if (error instanceof NotImplementedError) return c.json({ error: error.message }, 501);
    if (error instanceof ApprovalError) return c.json({ error: error.message, code: error.code }, 400);
    return c.json({ error: error instanceof Error ? error.message : String(error) }, 500);
  });

  const providerName = async (id: string) => (await deps.providers.get(id).getCapabilities()).displayName;

  /** Gets a quote with its reference rate and spread filled in. */
  const quoteFrom = async (providerId: string, request: QuoteRequest): Promise<OffRampQuote> => {
    const quote = await deps.providers.get(providerId).getQuote(request);
    if (deps.fx && !quote.referenceRate) {
      const reference = await deps.fx.usdRate(quote.outputCurrency);
      quote.referenceRate = reference;
      quote.spreadBps = spreadBps(quote.exchangeRate, reference);
    }
    return quote;
  };

  app.get('/health', (c) => c.json({ ok: true, providers: deps.providers.all().map((p) => p.id) }));

  app.get('/events', (c) => {
    const after = Number(c.req.query('after') || '0');
    return c.json(store.listEvents(Number.isFinite(after) ? after : 0));
  });

  app.post('/events', async (c) => {
    const body = await c.req.json<{ source?: 'api' | 'agent' | 'system'; label: string; detail?: string; tone?: 'ok' | 'warn' | 'err' }>();
    if (!body?.label) return c.json({ error: 'label required' }, 400);
    return c.json(store.log({ source: body.source ?? 'agent', label: body.label, detail: body.detail, tone: body.tone }), 201);
  });

  /** What the web app needs to know before the first screen: test money or not, and the tolerance. */
  app.get('/config', (c) =>
    c.json({
      walletMode: deps.wallet?.mode ?? 'none',
      sandbox: deps.wallet?.mode === 'sandbox',
      usdcAsset: deps.usdcAsset,
      toleranceBps,
    }),
  );

  /** TEST MONEY ONLY: show the user's test USDC balance and give them some to start. */
  app.get('/wallet/:address/balance', (c) => {
    const address = c.req.param('address');
    if (deps.wallet?.mode !== 'sandbox' || !deps.usdcAsset) return c.json({ error: 'Not available' }, 404);
    const balance = (deps.wallet as { ensureFunded?: (a: string, w: string, n: bigint) => bigint; balance?: (a: string, w: string) => bigint }).ensureFunded?.(deps.usdcAsset, address, 1_000_000_000n) ?? 0n;
    return c.json({ address, asset: 'USDC', balance: formatAmount(balance, USDC_DECIMALS), balanceMinor: balance.toString() });
  });

  app.post('/providers/search', async (c) => {
    const request = await c.req.json<EligibilityRequest>();
    return c.json(await deps.providers.search(request));
  });

  /** Quotes from every eligible provider, ranked by net payout. Live and indicative stay separate. */
  app.post('/quotes', async (c) => {
    const request = await c.req.json<QuoteRequest>();
    store.log({ source: 'api', label: 'get_quotes', detail: `${request.inputAmount} USDC -> ${request.destination.country} ${request.destination.method}` });
    const search = await deps.providers.search(request);
    const failures: Array<{ providerId: string; error: string }> = [];
    const quotes: OffRampQuote[] = [];
    await Promise.all(
      search.eligible.map(async (caps) => {
        try {
          quotes.push(await quoteFrom(caps.providerId, request));
        } catch (error) {
          failures.push({ providerId: caps.providerId, error: error instanceof Error ? error.message : String(error) });
        }
      }),
    );
    const names = Object.fromEntries(search.eligible.map((caps) => [caps.providerId, caps.displayName]));
    const ranked = rankQuotes(quotes);
    const withRef = (list: OffRampQuote[]) =>
      list.map((quote) => ({ ...store.saveQuote(quote, request), providerName: names[quote.providerId] ?? quote.providerId }));
    const live = withRef(ranked.live);
    store.log({ source: 'api', label: 'quotes_ready', detail: live[0] ? `${live.length} live, best ${live[0].providerName} ${live[0].quote.netPayout} ${live[0].quote.outputCurrency}` : 'no live quotes', tone: live[0] ? 'ok' : 'warn' });
    return c.json({
      live,
      indicative: withRef(ranked.indicative),
      ineligible: search.ineligible,
      failures,
    });
  });

  /**
   * One call from "Cash out" to "ready to approve": refreshes the quote if it expired (silently, if
   * the payout stays within tolerance), creates the provider order, and drafts the allowance and the
   * Sumback policy the owner approves with one prompt. Moves no money. Idempotent per idempotencyKey.
   */
  app.post('/cashout', async (c) => {
    const body = await c.req.json<{ quoteRef: string; wallet: string; beneficiary: Record<string, string>; idempotencyKey: string }>();
    const existing = store.payoutByIdempotencyKey(body.idempotencyKey);
    if (existing?.allowance) {
      return c.json({ payout: serializePayout(existing), approval: approvalPayload(existing, await providerName(existing.quote.providerId)) });
    }
    if (!deps.serviceAgent || !deps.usdcAsset) throw new NotImplementedError('Cash-out (service agent or USDC asset not configured)');

    let stored: StoredQuote | undefined = store.quote(body.quoteRef);
    if (!stored) return c.json({ error: 'Unknown quoteRef' }, 404);
    if (stored.quote.quoteType === 'indicative') throw new IndicativeOnlyError(stored.quote.providerId);

    if (isQuoteExpired(stored.quote, now())) {
      const fresh = await quoteFrom(stored.quote.providerId, stored.request);
      const floor = minimumPayout(stored.quote, toleranceBps);
      const freshNet = parseAmount(fresh.netPayout, currencyDecimals(fresh.outputCurrency));
      const refreshed = store.saveQuote(fresh, stored.request);
      if (freshNet < floor) {
        return c.json({ error: 'The rate moved more than your tolerance. Check the new amount.', quoteRef: refreshed.ref, quote: fresh }, 409);
      }
      stored = refreshed;
    }
    const quote = stored.quote;

    let record = createPayoutRecord(crypto.randomUUID(), body.idempotencyKey, now());
    record = transition(record, 'ELIGIBILITY_CHECK', undefined, now());
    record = transition(record, 'QUOTE_RECEIVED', undefined, now());

    const order = await deps.providers.get(quote.providerId).createPayout({
      quote,
      beneficiary: body.beneficiary,
      idempotencyKey: body.idempotencyKey,
    });
    store.log({ source: 'api', label: 'request_approval', detail: `${quote.providerId} ${quote.inputAmount} USDC -> ${quote.netPayout} ${quote.outputCurrency}`, tone: 'ok' });

    const allowance: Allowance = {
      version: ALLOWANCE_VERSION,
      wallet: body.wallet,
      provider: order.deposit.address,
      asset: deps.usdcAsset,
      maxAmount: parseAmount(order.deposit.amount, USDC_DECIMALS),
      minNetPayout: minimumPayout(quote, toleranceBps),
      payoutCurrency: quote.outputCurrency,
      quoteId: quoteIdHash(quote.providerQuoteId ?? order.transactionId),
      expiresAt: BigInt(Math.floor(new Date(quote.quoteExpiresAt).getTime() / 1000)),
      nonce: freshNonce(now()),
    };
    const policy: SumbackPolicy = buildSumbackPolicy(allowance, deps.serviceAgent, nowSeconds());

    record = transition(record, 'AWAITING_APPROVAL', undefined, now());
    const payout = store.savePayout({
      record,
      quote,
      beneficiary: body.beneficiary,
      providerTransactionId: order.transactionId,
      deposit: order.deposit,
      ...(order.interactiveUrl ? { interactiveUrl: order.interactiveUrl } : {}),
      allowance,
      policy,
    });
    return c.json(
      {
        payout: serializePayout(payout),
        approval: approvalPayload(payout, await providerName(quote.providerId)),
        approvalUrl: deps.webUrl ? `${deps.webUrl}/approve/${payout.record.id}` : undefined,
      },
      201,
    );
  });

  /** Pays the provider from the policy wallet. The wallet enforces the policy; a refusal is final. */
  const execute = async (payout: StoredPayout) => {
    if (!deps.wallet || !payout.policyHash || !payout.allowance || !payout.deposit) return;
    try {
      if (deps.wallet.mode === 'sandbox') {
        const w = deps.wallet as { ensureFunded?: (a: string, wallet: string, amount: bigint) => bigint; balance?: (a: string, wallet: string) => bigint };
        const have = w.balance?.(payout.allowance.asset, payout.allowance.wallet) ?? 0n;
        if (have < payout.allowance.maxAmount) w.ensureFunded?.(payout.allowance.asset, payout.allowance.wallet, payout.allowance.maxAmount - have);
      }
      const result = await deps.wallet.transfer({
        policyHash: payout.policyHash,
        from: payout.allowance.wallet,
        asset: payout.allowance.asset,
        recipient: payout.deposit.address,
        amount: payout.allowance.maxAmount,
      });
      if (result.refused) {
        payout.record = transition(payout.record, 'POLICY_REFUSED', result.refused, now());
        store.log({ source: 'api', label: 'policy_refused', detail: result.refused, tone: 'err' });
        return;
      }
      payout.txHash = result.txHash;
      payout.record = transition(payout.record, 'CRYPTO_SENT', undefined, now());
      store.log({ source: 'api', label: 'crypto_sent', detail: result.txHash, tone: 'ok' });
    } catch {
      // Network trouble: the allowance stays active and POST /payouts/:id/execute retries.
    }
  };

  /**
   * The owner approved on their device: one ML-DSA signature over the allowance (plus, on a network,
   * the `approve_and_grant` transaction their passkey signed). Confirms it, then pays straight away.
   */
  app.post('/payouts/:id/approve', async (c) => {
    const payout = store.payout(c.req.param('id'));
    if (!payout?.allowance || !payout.policy) return c.json({ error: 'Unknown payout' }, 404);
    if (payout.record.status.state !== 'AWAITING_APPROVAL') return c.json(serializePayout(payout));
    if (!deps.wallet) throw new NotImplementedError('Approvals (no wallet configured)');

    if (payout.allowance.expiresAt <= nowSeconds()) {
      payout.record = transition(payout.record, 'QUOTE_EXPIRED', 'The approval window closed. Get a new quote.', now());
      return c.json(serializePayout(payout), 410);
    }

    const body = await c.req.json<{ signature: string; publicKey?: string; txHash?: string }>();
    const { policyHash } = await deps.wallet.confirmApproval({
      allowance: payout.allowance,
      policy: payout.policy,
      signature: fromHex(body.signature),
      ...(body.publicKey ? { publicKey: fromHex(body.publicKey) } : {}),
      ...(body.txHash ? { txHash: body.txHash } : {}),
    });
    payout.allowanceHash = toHex(allowanceHash(payout.allowance));
    payout.policyHash = policyHash;
    payout.record = transition(payout.record, 'ALLOWANCE_ACTIVE', undefined, now());
    store.log({ source: 'api', label: 'allowance_active', detail: payout.record.id.slice(0, 8), tone: 'ok' });

    // Sandbox makes the send step visible: the user sends test USDC after approving.
    if (deps.wallet?.mode !== 'sandbox') {
      await execute(payout);
    }
    return c.json(serializePayout(payout), refusedOr200(payout));
  });

  /** Retries the payment when approval succeeded but the transfer did not go out. Safe to repeat. */
  app.post('/payouts/:id/execute', async (c) => {
    const payout = store.payout(c.req.param('id'));
    if (!payout) return c.json({ error: 'Unknown payout' }, 404);
    if (payout.record.status.state !== 'ALLOWANCE_ACTIVE') return c.json(serializePayout(payout));
    if (!deps.wallet) throw new NotImplementedError('Wallet execution (no wallet configured)');
    await execute(payout);
    const detail = payout.record.status.state as string;
    store.log({ source: 'api', label: 'execute', detail, tone: detail === 'POLICY_REFUSED' ? 'err' : detail === 'CRYPTO_SENT' ? 'ok' : 'warn' });
    return c.json(serializePayout(payout), refusedOr200(payout));
  });

  /** Where a payout stands. While money is moving, asks the provider and records every stage it passed. */
  app.get('/payouts/:id', async (c) => {
    const payout = store.payout(c.req.param('id'));
    if (!payout) return c.json({ error: 'Unknown payout' }, 404);
    if (IN_FLIGHT.includes(payout.record.status.state) && payout.providerTransactionId) {
      try {
        const reported = await deps.providers.get(payout.quote.providerId).getTransactionStatus(payout.providerTransactionId);
        payout.record = advanceTo(payout.record, reported.state, now());
      } catch {
        // Provider unreachable: show the last known state.
      }
    }
    return c.json(serializePayout(payout));
  });

  app.post('/webhooks/:providerId', () => {
    // TODO: verify the provider's webhook signature, map its status to the lifecycle, reconcile with the ledger.
    throw new NotImplementedError('Provider webhooks');
  });

  return app;
}
