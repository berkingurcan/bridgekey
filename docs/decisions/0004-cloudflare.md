# 0004: Hosting on Cloudflare Workers

**Status:** accepted, 2026-12-11

## Decision

BridgeKey deploys as **one Cloudflare Worker** (`wrangler.jsonc`):

- **Web app:** `apps/web/dist`, served by Workers Static Assets with single-page-app fallback. Only `/api/*` runs Worker
  code (`run_worker_first`), so page loads cost nothing.
- **API:** `services/api/src/worker.ts` strips `/api` and forwards to **one Durable Object** (`BridgeKeyState`), which
  runs the same Hono app as the Node server. `services/api/src/setup.ts` builds the app for both.

## Why one Durable Object

The API keeps quotes, payouts and the sandbox wallet in memory. Plain Workers spread requests over many short-lived
instances, so a quote fetched while typing could be missing on "Cash out". A single Durable Object gives every request
the same state. Throughput is far beyond a hackathon demo.

## Not losing state

After each request that changes something (any non-GET, plus `GET /payouts/:id`, which records provider stages), the
Durable Object writes a snapshot to its storage: `version`, `store`, `sandbox`. On start it restores from it.
Snapshots are plain data (bigints, bytes, Dates), which Durable Object storage keeps as is. Quotes are dropped an hour
after they expire to keep snapshots small. `services/api/test/restart.test.ts` checks that a cash-out survives
restarts at every step; the same was checked by hand with `wrangler dev`.

## CPU time

Measured with `npx tsx scripts/cpu-bench.ts` (Node, includes the snapshot):

| Request | First after start | Warm |
|---|---|---|
| `POST /quotes` | ~20 ms | ~0.5 ms |
| `POST /cashout` | ~6 ms | ~1.5 ms |
| `POST /payouts/:id/approve` (ML-DSA-65 verify) | ~21 ms | ~3 ms |
| `GET /payouts/:id` | ~3 ms | ~0.3 ms |

The Workers Free plan allows 10 ms of CPU per request, so the first requests after a cold start can fail (error 1102)
while warm ones fit. The Workers Paid plan (30 s default) has no such issue. For judging, use the paid plan or warm the
Worker before demoing.

## Limits

- Sandbox mode only for now; Testnet mode needs the Sumback adapter (docs/decisions/0002).
- One Durable Object is one location: users far from it see extra latency on API calls (not on page loads).
- `wrangler dev` runs the same code locally, with Durable Object storage under `.wrangler/`.
