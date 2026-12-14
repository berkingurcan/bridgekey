import { describe, expect, it } from 'vitest';
import {
  evaluateEligibility,
  SandboxLedger,
  type OffRampProvider,
  type OffRampQuote,
  type ProviderCapabilities,
  type QuoteRequest,
} from '@bridgekey/core';
import { generateKeyPair, signAllowance, toHex, type Allowance } from '@bridgekey/pq';
import { IndicativeProvider, mantecaCaps, placeholderFees, ProviderRegistry, SandboxProvider } from '@bridgekey/providers';
import { SandboxWallet, type ServiceAgent } from '@bridgekey/wallet';
import { StrKey } from '@stellar/stellar-sdk';
import { createApp } from '../src/app.js';
import { MemoryStore } from '../src/store.js';

const START = new Date('2026-12-10T12:00:00Z');

const request: QuoteRequest = {
  user: { residenceCountry: 'BR', citizenship: 'BR', idTypes: ['national_id'], hasLocalBankAccount: true },
  destination: { country: 'BR', currency: 'BRL', method: 'pix' },
  inputAsset: 'USDC',
  inputNetwork: 'stellar',
  inputAmount: '500',
};

const WALLET = StrKey.encodeContract(Buffer.alloc(32, 1));
const USDC = StrKey.encodeContract(Buffer.alloc(32, 3));
const agent: ServiceAgent = {
  agentId: 1n,
  revision: 1n,
  signer: StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 4)),
  verificationProvider: StrKey.encodeContract(Buffer.alloc(32, 5)),
  requiredChecks: ['Metadata'],
  maxAssessmentAge: 86_400n,
  maxRiskScore: 30,
};
const owner = generateKeyPair(new Uint8Array(32).fill(7));

/** A live provider whose rate can be moved by the test. */
function fakeLive(clock: () => Date) {
  const caps: ProviderCapabilities = { ...mantecaCaps, providerId: 'fake-live', displayName: 'Fake Live', quoteType: 'live' };
  const state = { net: '2730.00', calls: 0 };
  const provider: OffRampProvider = {
    id: 'fake-live',
    getCapabilities: async () => caps,
    checkEligibility: async (r) => evaluateEligibility(caps, r),
    getQuote: async (r): Promise<OffRampQuote> => {
      state.calls += 1;
      return {
        providerId: 'fake-live',
        providerQuoteId: `q-${state.calls}`,
        inputAsset: 'USDC',
        inputNetwork: r.inputNetwork,
        inputAmount: r.inputAmount,
        outputCurrency: 'BRL',
        grossPayout: '2750.00',
        totalFees: '20.00',
        netPayout: state.net,
        exchangeRate: '5.500000',
        payoutMethod: 'pix',
        estimatedArrival: 'minutes',
        quoteExpiresAt: new Date(clock().getTime() + 5 * 60_000).toISOString(),
        eligibility: { supported: true, passportSupported: true, localBankRequired: true, kycLevel: 'full' },
        quoteType: 'live',
      };
    },
    createPayout: async () => ({
      providerId: 'fake-live',
      transactionId: 'tx-1',
      deposit: { address: StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 9)), amount: '500', asset: 'USDC', network: 'stellar' },
      status: { state: 'AWAITING_APPROVAL', updatedAt: clock().toISOString() },
    }),
    getTransactionStatus: async () => ({ state: 'FIAT_PAYOUT_PENDING', updatedAt: clock().toISOString() }),
  };
  return { provider, state };
}

function setup() {
  let clock = START;
  const now = () => clock;
  const tick = (ms: number) => {
    clock = new Date(clock.getTime() + ms);
  };
  const ledger = new SandboxLedger(now);
  const live = fakeLive(now);
  const providers = new ProviderRegistry()
    .register(live.provider)
    .register(new SandboxProvider(ledger, async () => '5.500000', now))
    .register(new IndicativeProvider(mantecaCaps, placeholderFees, async () => '5.500000', now));
  const app = createApp({
    providers,
    store: new MemoryStore(),
    now,
    fx: { usdRate: async () => '5.555555' },
    wallet: new SandboxWallet(ledger, now),
    serviceAgent: agent,
    usdcAsset: USDC,
  });
  const post = (path: string, body: unknown) =>
    app.request(path, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
  const get = async <T>(path: string) => (await (await app.request(path)).json()) as T;
  return { app, post, get, tick, live };
}

type Quotes = { live: Array<{ ref: string; providerName: string; quote: OffRampQuote }>; indicative: Array<{ ref: string }> };
type Approval = {
  summary: { send: string; receive: string; atLeast: string; currency: string; provider: string; sandbox: boolean };
  allowance: Record<string, string>;
  allowanceHash: string;
  policy: { policyId: string; allowedRecipients: string[] };
  policyXdr: string;
};
type Payout = { id: string; status: { state: string }; history: Array<{ state: string }>; txHash?: string };

/** Turns the JSON allowance back into the typed one the owner's device signs. */
function parseAllowance(json: Record<string, string>): Allowance {
  return {
    version: Number(json.version),
    wallet: json.wallet!,
    provider: json.provider!,
    asset: json.asset!,
    maxAmount: BigInt(json.maxAmount!),
    minNetPayout: BigInt(json.minNetPayout!),
    payoutCurrency: json.payoutCurrency!,
    quoteId: new Uint8Array(Buffer.from(json.quoteId!, 'hex')),
    expiresAt: BigInt(json.expiresAt!),
    nonce: BigInt(json.nonce!),
  };
}

describe('quotes', () => {
  it('ranks quotes, keeps live and indicative apart, and names the provider', async () => {
    const { post } = setup();
    const body = (await (await post('/quotes', request)).json()) as Quotes;
    expect(body.live.map((q) => q.quote.providerId)).toEqual(['fake-live', 'sandbox']);
    expect(body.live[1]?.quote.sandbox).toBe(true);
    expect(body.live[1]?.providerName).toBe('Sandbox (test money)');
    expect(body.indicative).toHaveLength(1);
    expect(body.live[0]?.quote.spreadBps).toBe(100); // 5.50 vs reference 5.555555
  });
});

describe('one-call cash-out', () => {
  it('drafts an allowance with 1% tolerance and a policy tied to it, idempotently', async () => {
    const { post } = setup();
    const quotes = (await (await post('/quotes', request)).json()) as Quotes;
    const body = { quoteRef: quotes.live[0]!.ref, wallet: WALLET, beneficiary: { pixKey: 'x' }, idempotencyKey: 'k1' };

    const res = await post('/cashout', body);
    expect(res.status).toBe(201);
    const { payout, approval } = (await res.json()) as { payout: Payout; approval: Approval };
    expect(payout.status.state).toBe('AWAITING_APPROVAL');
    expect(approval.summary).toMatchObject({ send: '500', receive: '2730.00', atLeast: '2702.70', currency: 'BRL', provider: 'Fake Live', sandbox: false });
    expect(approval.allowance.minNetPayout).toBe('270270');
    expect(approval.policy.policyId).toBe(approval.allowanceHash);
    expect(approval.policy.allowedRecipients).toEqual([approval.allowance.provider]);
    expect(approval.policyXdr.length).toBeGreaterThan(100);

    const again = (await (await post('/cashout', body)).json()) as { payout: Payout };
    expect(again.payout.id).toBe(payout.id);
  });

  it('refreshes an expired quote without asking, when the payout stays within tolerance', async () => {
    const { post, tick, live } = setup();
    const quotes = (await (await post('/quotes', request)).json()) as Quotes;
    tick(6 * 60_000);
    live.state.net = '2710.00'; // -0.7%: within 1%
    const res = await post('/cashout', { quoteRef: quotes.live[0]!.ref, wallet: WALLET, beneficiary: {}, idempotencyKey: 'k2' });
    expect(res.status).toBe(201);
    expect(((await res.json()) as { approval: Approval }).approval.summary.receive).toBe('2710.00');
  });

  it('asks again when the rate moved more than the tolerance', async () => {
    const { post, tick, live } = setup();
    const quotes = (await (await post('/quotes', request)).json()) as Quotes;
    tick(6 * 60_000);
    live.state.net = '2690.00'; // -1.5%
    const res = await post('/cashout', { quoteRef: quotes.live[0]!.ref, wallet: WALLET, beneficiary: {}, idempotencyKey: 'k3' });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { quoteRef: string }).quoteRef).toBeTruthy();
  });

  it('refuses an indicative quote', async () => {
    const { post } = setup();
    const quotes = (await (await post('/quotes', request)).json()) as Quotes;
    const res = await post('/cashout', { quoteRef: quotes.indicative[0]!.ref, wallet: WALLET, beneficiary: {}, idempotencyKey: 'k4' });
    expect(res.status).toBe(409);
  });
});

describe('approve and pay (sandbox)', () => {
  async function cashout(env: ReturnType<typeof setup>) {
    const quotes = (await (await env.post('/quotes', request)).json()) as Quotes;
    const sandbox = quotes.live.find((q) => q.quote.providerId === 'sandbox')!;
    return (await (
      await env.post('/cashout', { quoteRef: sandbox.ref, wallet: WALLET, beneficiary: { pixKey: 'x' }, idempotencyKey: crypto.randomUUID() })
    ).json()) as { payout: Payout; approval: Approval };
  }

  it('one signature approves, the send pays, then the tracker walks every stage', async () => {
    const env = setup();
    const { payout, approval } = await cashout(env);
    expect(approval.summary.sandbox).toBe(true);
    const signature = toHex(signAllowance(parseAllowance(approval.allowance), owner.secretKey));

    const approved = await env.post(`/payouts/${payout.id}/approve`, { signature, publicKey: toHex(owner.publicKey) });
    expect(approved.status).toBe(200);
    expect(((await approved.json()) as Payout).status.state).toBe('ALLOWANCE_ACTIVE');
    const res = await env.post(`/payouts/${payout.id}/execute`, {});
    const paid = (await res.json()) as Payout;
    expect(res.status).toBe(200);
    expect(paid.status.state).toBe('CRYPTO_SENT');
    expect(paid.txHash).toMatch(/^sandbox-/);

    env.tick(10_000);
    const done = await env.get<Payout>(`/payouts/${payout.id}`);
    expect(done.status.state).toBe('COMPLETED');
    expect(done.history.map((h) => h.state).slice(-4)).toEqual(['CRYPTO_SENT', 'CRYPTO_RECEIVED', 'FIAT_PAYOUT_PENDING', 'COMPLETED']);

    // Approving twice changes nothing.
    const twice = (await (await env.post(`/payouts/${payout.id}/approve`, { signature })).json()) as Payout;
    expect(twice.status.state).toBe('COMPLETED');
  });

  it('the second cash-out needs no key: the registered one is used', async () => {
    const env = setup();
    const first = await cashout(env);
    await env.post(`/payouts/${first.payout.id}/approve`, {
      signature: toHex(signAllowance(parseAllowance(first.approval.allowance), owner.secretKey)),
      publicKey: toHex(owner.publicKey),
    });
    const second = await cashout(env);
    await env.post(`/payouts/${second.payout.id}/approve`, {
      signature: toHex(signAllowance(parseAllowance(second.approval.allowance), owner.secretKey)),
    });
    const res = await env.post(`/payouts/${second.payout.id}/execute`, {});
    expect(((await res.json()) as Payout).status.state).toBe('CRYPTO_SENT');
  });

  it('rejects a signature from another key and leaves the payout waiting', async () => {
    const env = setup();
    const { payout, approval } = await cashout(env);
    const intruder = generateKeyPair(new Uint8Array(32).fill(9));
    const res = await env.post(`/payouts/${payout.id}/approve`, {
      signature: toHex(signAllowance(parseAllowance(approval.allowance), intruder.secretKey)),
      publicKey: toHex(owner.publicKey),
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe('BadSignature');
    expect((await env.get<Payout>(`/payouts/${payout.id}`)).status.state).toBe('AWAITING_APPROVAL');
  });

  it('closes the approval once the quote expired', async () => {
    const env = setup();
    const { payout, approval } = await cashout(env);
    env.tick(11 * 60_000);
    const res = await env.post(`/payouts/${payout.id}/approve`, {
      signature: toHex(signAllowance(parseAllowance(approval.allowance), owner.secretKey)),
      publicKey: toHex(owner.publicKey),
    });
    expect(res.status).toBe(410);
  });
});
