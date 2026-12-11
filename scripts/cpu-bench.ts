/**
 * Rough CPU cost per API request, to compare with Cloudflare's per-request CPU limit.
 * Includes the snapshot the Durable Object saves after each request (structured clone ≈ its storage encoding).
 * Run: npx tsx scripts/cpu-bench.ts
 */
import { generateKeyPair, signAllowance, toHex } from '../packages/pq/src/index.js';
import { allowanceFromJson, encodeStrKey, type AllowanceJson } from '../packages/pq/src/lite.js';
import { buildRuntime } from '../services/api/src/setup.js';

const rt = buildRuntime({});
const owner = generateKeyPair(new Uint8Array(32).fill(7));
const wallet = encodeStrKey('contract', new Uint8Array(32).fill(1));
const request = {
  user: { residenceCountry: 'BR', citizenship: 'BR', idTypes: ['national_id'], hasLocalBankAccount: true },
  destination: { country: 'BR', currency: 'BRL', method: 'pix' },
  inputAsset: 'USDC', inputNetwork: 'stellar', inputAmount: '100',
};

async function measure<T>(fn: () => Promise<T>): Promise<[T, number]> {
  const start = process.cpuUsage();
  const result = await fn();
  structuredClone(rt.snapshot());
  const used = process.cpuUsage(start);
  return [result, (used.user + used.system) / 1000];
}
// Response shapes are checked by the API tests; this script only times requests.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const post = async (path: string, body: unknown): Promise<Json> => {
  const response = await rt.app.request(path, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
  return response.json();
};
const get = async (path: string): Promise<Json> => (await rt.app.request(path)).json();

const rows: Record<string, number[]> = { quotes: [], cashout: [], approve: [], status: [] };
for (let i = 0; i < 12; i++) {
  const [quotes, q] = await measure(() => post('/quotes', request));
  const ref = quotes.live.find((o: Json) => o.quote.providerId === 'sandbox').ref;
  const [cash, c] = await measure(() => post('/cashout', { quoteRef: ref, wallet, beneficiary: { pixKey: 'x' }, idempotencyKey: `k${i}` }));
  const signature = toHex(signAllowance(allowanceFromJson(cash.approval.allowance as AllowanceJson), owner.secretKey));
  const [, a] = await measure(() => post(`/payouts/${cash.payout.id}/approve`, { signature, publicKey: toHex(owner.publicKey) }));
  const [, s] = await measure(() => get(`/payouts/${cash.payout.id}`));
  rows.quotes!.push(q); rows.cashout!.push(c); rows.approve!.push(a); rows.status!.push(s);
}
const median = (xs: number[]) => [...xs].sort((x, y) => x - y)[Math.floor(xs.length / 2)]!;
for (const [name, xs] of Object.entries(rows)) {
  console.log(`${name.padEnd(8)} first ${xs[0]!.toFixed(1).padStart(6)} ms   warm median ${median(xs.slice(2)).toFixed(1).padStart(5)} ms`);
}
