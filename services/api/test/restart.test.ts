import { describe, expect, it } from 'vitest';
import type { OffRampQuote, QuoteRequest } from '@bridgekey/core';
import { generateKeyPair, signAllowance, toHex } from '@bridgekey/pq';
import { allowanceFromJson, encodeStrKey, type AllowanceJson } from '@bridgekey/pq/lite';
import { buildRuntime, type Runtime } from '../src/setup.js';

const request: QuoteRequest = {
  user: { residenceCountry: 'PH', citizenship: 'PH', idTypes: ['national_id'], hasLocalBankAccount: true },
  destination: { country: 'PH', currency: 'PHP', method: 'local_wallet' },
  inputAsset: 'USDC',
  inputNetwork: 'stellar',
  inputAmount: '200',
};
const WALLET = encodeStrKey('contract', new Uint8Array(32).fill(1));
const owner = generateKeyPair(new Uint8Array(32).fill(7));

type Quotes = { live: Array<{ ref: string; quote: OffRampQuote }> };
type Payout = { id: string; status: { state: string } };
type Cashout = { payout: Payout; approval: { allowance: AllowanceJson } };

function clock() {
  let t = new Date('2026-12-11T12:00:00Z');
  return { now: () => t, tick: (ms: number) => (t = new Date(t.getTime() + ms)) };
}

const call = async <T>(rt: Runtime, path: string, body?: unknown) => {
  const res = await rt.app.request(path, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
  return { status: res.status, body: (await res.json()) as T };
};

/** Durable Object storage keeps values the way structured clone does: plain data, no class instances. */
const restart = (rt: Runtime, now: () => Date) => buildRuntime({}, structuredClone(rt.snapshot()), now);

describe('state survives a restart (as when Cloudflare recycles the Durable Object)', () => {
  it('keeps quotes, payouts, the registered key and the sandbox money', async () => {
    const { now, tick } = clock();
    let rt = buildRuntime({}, undefined, now);

    const quotes = await call<Quotes>(rt, '/quotes', request);
    const [first, second] = [quotes.body.live[0]!, (await call<Quotes>(rt, '/quotes', request)).body.live[0]!];
    expect(first.quote.providerId).toBe('sandbox');

    const a = await call<Cashout>(rt, '/cashout', { quoteRef: first.ref, wallet: WALLET, beneficiary: { walletNumber: '0917' }, idempotencyKey: 'a' });
    rt = restart(rt, now);

    const signature = toHex(signAllowance(allowanceFromJson(a.body.approval.allowance), owner.secretKey));
    const approved = await call<Payout>(rt, `/payouts/${a.body.payout.id}/approve`, { signature, publicKey: toHex(owner.publicKey) });
    expect(approved.body.status.state).toBe('ALLOWANCE_ACTIVE');
    const sent = await call<Payout>(rt, `/payouts/${a.body.payout.id}/execute`, {});
    expect(sent.body.status.state).toBe('CRYPTO_SENT');

    rt = restart(rt, now);
    tick(10_000);
    expect((await call<Payout>(rt, `/payouts/${a.body.payout.id}`)).body.status.state).toBe('COMPLETED');

    // A quote fetched before the restarts still cashes out, and the key registered earlier is still known.
    const b = await call<Cashout>(rt, '/cashout', { quoteRef: second.ref, wallet: WALLET, beneficiary: { walletNumber: '0917' }, idempotencyKey: 'b' });
    expect(b.status).toBe(201);
    rt = restart(rt, now);
    const signatureB = toHex(signAllowance(allowanceFromJson(b.body.approval.allowance), owner.secretKey));
    await call<Payout>(rt, `/payouts/${b.body.payout.id}/approve`, { signature: signatureB });
    expect((await call<Payout>(rt, `/payouts/${b.body.payout.id}/execute`, {})).body.status.state).toBe('CRYPTO_SENT');

    // The same idempotency key still returns the same payout.
    const again = await call<Cashout>(rt, '/cashout', { quoteRef: first.ref, wallet: WALLET, beneficiary: {}, idempotencyKey: 'a' });
    expect(again.body.payout.id).toBe(a.body.payout.id);
  });

  it('drops quotes an hour after they expire, so storage stays small', async () => {
    const { now, tick } = clock();
    const rt = buildRuntime({}, undefined, now);
    await call(rt, '/quotes', request);
    expect(rt.snapshot().store.quotes.length).toBeGreaterThan(0);
    tick(2 * 60 * 60_000);
    expect(rt.snapshot().store.quotes).toHaveLength(0);
  });
});
