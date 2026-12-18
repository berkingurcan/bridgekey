# BridgeKey

**An AI-assisted cash-out prototype for Stellar USDC. It compares eligible routes, asks the user to approve the terms, and tracks the payout.**

> Built for **Build Your Bridge** (Stellar Chile × Stellar Türkiye × Rise In), December 8–20, 2026.
> The hosted demo uses **sandbox funds**. The Soroban allowance verifier is deployed separately on Stellar Testnet.

[Try the sandbox](https://bridgekey.berkingurcan.workers.dev/) · [View the pitch](https://bridgekey.berkingurcan.workers.dev/pitch) · [Watch the demo video](https://raw.githubusercontent.com/berkingurcan/bridgekey/main/docs/bridgekey-demo.mp4)

---

## The problem

People who hold USDC on Stellar eventually need local money in a bank account or wallet. Getting there is harder than it looks:

- **Every provider covers different countries, payout methods and networks.** A provider that "accepts USDC" may not accept USDC *on Stellar*.
- **Eligibility is personal.** Payout support in a country doesn't mean every citizenship, residency status, ID type or bank account is accepted. Someone living in Brazil with a Turkish passport gets a different answer than a Brazilian citizen.
- **Quotes aren't comparable.** Fees, exchange-rate spreads and network costs are shown differently by each provider, so the amount that actually arrives is hard to see.
- **Doing it by hand takes many steps:** research providers, open accounts, compare, send USDC, track the payout.

Off-ramp aggregators already exist. BridgeKey's angle is narrower and deeper:

1. **Built for Stellar.** Network compatibility is a first-class filter, and Stellar's standard anchor protocols are a built-in adapter.
2. **Eligibility first.** BridgeKey shows only the providers *this user* can actually use, ranked by **net payout**.
3. **An agent that acts within limits.** The agent does the legwork, while an on-chain policy wallet decides what it is allowed to pay.

---

## What it does

```
You:    "Cash out 100 USDC to my Pix account in BRL."

Agent:  Finds providers that serve you in Brazil and accept Stellar USDC
        → compares net payout, fees, spread, speed and KYC needs
        → recommends the best eligible offer and explains why

You:    Review the quote and approve the terms on your device with ML-DSA-65.

Demo:   You simulate the wallet transfer. The sandbox provider reports status
        as the tracker progresses to Paid.
```

<p align="center">
  <img src="apps/web/public/screens/cash-out.png" width="250" alt="Sandbox quote for 100 USDC to Brazilian reais">
  <img src="apps/web/public/screens/approve.png" width="250" alt="Approval screen listing the payment terms">
  <img src="apps/web/public/screens/paid.png" width="250" alt="Tracker showing a completed simulated payout">
</p>

**The app keeps the quote and payout details together.** Quotes load as you type, and BridgeKey selects the highest eligible net payout. The app suggests a destination from the device and remembers payout details for the next session.

**Core rule: you set the limits, and the agent works inside them.** The model decides what to propose. The wallet contract decides whether a payment goes through. An agent that is talked into overspending is refused on-chain.

### Design principles

- **Numbers in code, not in the model.** FX, fees and net payout are computed deterministically. The LLM interprets intent, explains choices and handles the flow.
- **Live and indicative quotes are never mixed.** A real provider quote and a stored estimate are labelled differently.
- **KYC stays with the provider.** The agent never collects identity documents. Users verify on the provider's own hosted screen.
- **Every refusal is visible.** Over-limit, unapproved-provider and expired-allowance payments are rejected by the wallet and shown to the user.

---

## Architecture

```
┌────────────────────────────────────────────────────────────┐
│ User                                                       │
│ BridgeKey web app  ·  or any MCP host (Claude Code, Codex) │
└─────────────────────────────┬──────────────────────────────┘
                              │
┌─────────────────────────────▼──────────────────────────────┐
│ BridgeKey Agent (MCP tools)                                │
│ find_providers · get_quotes · request_approval ·           │
│ check_status · retry_payment                               │
└─────────────────────────────┬──────────────────────────────┘
                              │
┌─────────────────────────────▼──────────────────────────────┐
│ BridgeKey Core Engine                                      │
│  ├─ Eligibility Engine  (country, citizenship, KYC, bank,  │
│  │                       USDC network)                     │
│  ├─ Quote Engine        (FX, fees, net payout,             │
│  │                       Reflector spread check)           │
│  ├─ Provider Router     (rank eligible offers)             │
│  └─ Execution Engine    (payout lifecycle, idempotency)    │
└──────────────┬──────────────────────────────┬──────────────┘
               │                              │
┌──────────────▼──────────────┐  ┌────────────▼──────────────┐
│ Provider adapters           │  │ Sumback policy wallet     │
│  ├─ Gaian      (APAC)       │  │ (Soroban smart wallet)    │
│  ├─ SEP-24/38  (Stellar     │  │  ├─ per-payment, daily    │
│  │   anchors)               │  │  │  and total limits      │
│  ├─ Manteca    (LatAm, if   │  │  ├─ approved recipients   │
│  │   access is granted)     │  │  ├─ expiry, freeze,       │
│  ├─ Indicative: MoonPay,    │  │  │  revoke                │
│  │   Ramp                   │  │  └─ allowance-verifier:   │
│  └─ Sandbox (test money)    │  │     ML-DSA + policy, one  │
│                             │  │     approval (new)        │
└──────────────┬──────────────┘  └────────────┬──────────────┘
               │      USDC on Stellar         │
               └──────────────┬───────────────┘
                              │
┌─────────────────────────────▼──────────────────────────────┐
│ Local payout rails: Pix · bank transfer · local wallets    │
└────────────────────────────────────────────────────────────┘
```

### Agent tools (MCP)

| Tool | What it does |
|---|---|
| `find_providers` | Lists providers that serve the user's country, payout method and USDC network, filtered by eligibility |
| `get_quotes` | Fetches live quotes (or labelled indicative ones) and normalizes them to net payout |
| `request_approval` | Creates a provider order and drafts the allowance with the provider, maximum amount, minimum net payout, and expiry. The hosted demo starts its own approval from the web quote screen |
| `check_status` | Tracks the payout until it completes, fails or is refunded |
| `retry_payment` | Re-sends an approved payment whose transfer did not go out. The wallet still refuses anything outside the allowance |

---

## Built on Sumback / stellar-agent-auth

BridgeKey reuses an existing open-source agent wallet so the hackathon time goes into the off-ramp itself.

**[stellar-agent-auth](https://github.com/CenekSanzak/stellar-agent-auth)** (Apache-2.0) provides the contracts, SDK and services behind **Sumback**, a Stellar smart wallet for AI agents. Its policies are adapted from ERC-8126 (agent verification) and ERC-8196 (agent authenticated wallet).

| Component | Origin | In BridgeKey |
|---|---|---|
| Policy smart wallet: per-payment, daily and total limits, approved recipients, expiry, freeze, revoke, on-chain audit chain | stellar-agent-auth (prior work) | Reused |
| Agent registry and verifier | stellar-agent-auth (prior work) | Reused |
| MCP agent-wallet package, SDK, CLI, fee sponsor, indexer | stellar-agent-auth (prior work) | Reused / extended |
| Provider adapters (Gaian, SEP-24/38, Manteca) | **New, built during the hackathon** | Core |
| Eligibility engine and quote normalization | **New** | Core |
| BridgeKey MCP tools and agent flow | **New** | Core |
| Reflector FX spread check | **New** | Core |
| ML-DSA allowance approval and one-prompt `approve_and_grant` | **New** | Core |
| BridgeKey web app | **New** | Core |

> Everything marked **New** was built between December 8 and 20, 2026. Prior work is listed so judges can see exactly what was done during the hackathon.

---

## Stellar tools used

| Tool | How BridgeKey uses it |
|---|---|
| **Smart wallet (Soroban)** | Sumback's policy wallet holds the user's USDC and enforces the agent's allowance on-chain |
| **Reflector** | Reference FX rate to measure each provider's spread. It never replaces the provider's real quote |
| **ML-DSA on Soroban** (Protocol 30, CAP-87) | Quantum-safe signature on the owner's allowance (see below) |
| **SEP-10 / SEP-24 / SEP-38** | Standard adapter for any compatible Stellar anchor (auth, hosted withdrawal, quotes) |
| **USDC on Stellar** | Settlement asset between the wallet and providers |
| *Smart Account Kit (stretch)* | *Passkey login for the wallet owner* |

**Ecosystem bonus:** Smart Wallets + Reflector.

---

## Quantum-safe approval

Stellar's **Protocol 30** (mainnet, November 2026) added ML-DSA signature verification to Soroban through **CAP-87**, covering ML-DSA-44, ML-DSA-65 and ML-DSA-87.

BridgeKey uses it for the moment that matters most: **the owner's permission to move money.**

1. **Quote.** Example: `500 USDC → R$ X net via Provider P, expires 12:30`.
2. **Allowance.** BridgeKey writes the terms as a Soroban struct: policy wallet, provider deposit address, USDC asset, maximum USDC, minimum net payout (1% below the quote by default), payout currency, quote id, expiry and nonce.
3. **What you see is what you sign.** The owner's device rebuilds the allowance bytes from the terms on screen and signs only if they match what the server sent. The ML-DSA-65 key lives on the device (made in the background on first visit, stored encrypted under a non-extractable WebCrypto key) and signs with the context string `bridgekey/allowance/v1`.
4. **One approval does everything.** `approve_and_grant` on the `allowance-verifier` contract runs under a single owner authorization. It registers the ML-DSA key the first time, verifies the signature with `ml_dsa_65_verify`, checks that the Sumback policy allows no more than the signed allowance (same recipient and asset, limits within the maximum, `policy_id` = allowance hash, ends with the allowance), and then calls Sumback's owner-only `approve_policy`. It can also revoke finished policies in the same call, because Sumback keeps at most 8 active policies per wallet.

The TypeScript side and the Rust contract are tested against each other with a shared fixture. It shows that both produce the same allowance XDR byte for byte, that Soroban accepts the signature made in TypeScript, and that the policy the API encodes decodes in the contract, passes the check and hashes the same on both sides. See [docs/decisions/0003](docs/decisions/0003-ml-dsa-allowance.md).

The result is a tamper-proof record of what the owner agreed to: which provider, how much, the minimum to receive and the deadline.

**Stretch goal:** register ML-DSA as a signer on the wallet itself, so the quantum-safe signature directly authorizes the transfer.

**Why now:** NIST's final transition plan (IR 8547, October 2026) deprecates Ed25519 and P-256, the curves behind Stellar keys and passkeys, after 2030 and disallows them after 2035.

**Limits, stated plainly:**

- Only contracts gain ML-DSA verification. Stellar accounts and the network itself still use Ed25519.
- The signature proves what the owner approved. It does not guarantee the provider's fiat payout.
- ML-DSA verification costs more compute than Ed25519. Measured fees are recorded in `docs/` during the build.

---

## Providers

> Coverage reflects provider documentation. The hosted demo uses the built-in sandbox adapter for executable quotes. The Gaian and Stellar anchor integrations still need end-to-end provider verification.

| Provider | Markets | Stellar USDC | Access | MVP role |
|---|---|---|---|---|
| **Gaian** | Vietnam, Philippines, Thailand | Yes (settles in USDC on Stellar) | Provider API keys | Adapter in development |
| **Stellar anchors (SEP-24/38)** | Depends on the anchor | Depends on the anchor | Provider setup varies | Adapter in development |
| **Manteca** | Latin America, with Pix per its docs | Listed in its docs | Partner onboarding | Live if access arrives, otherwise indicative |
| MoonPay | Sells USDC in 80+ countries | To verify | Business account | Indicative only |
| Ramp Network | Brazil and the Philippines (sell) | Varies by country | Partner | Indicative only |
| UnblockPay | Brazil (Pix), Mexico (SPEI) | Not listed | — | Not in MVP |
| XEROF | Thailand | ERC-20 only, $200 minimum fee | — | Not in MVP |
| **Sandbox** (BridgeKey) | Brazil, Philippines, Thailand, Vietnam | Simulated | Built in | **Test money**: live-style quotes and a payout that moves through every stage, so the whole flow can be clicked through. Always labelled in the UI |

> **Key filter:** a provider that accepts USDC doesn't necessarily accept USDC on Stellar. BridgeKey checks the network before anything else.

### Markets

- **MVP:** Brazil and Southeast Asia (Philippines, Thailand, Vietnam).
- **Türkiye: research only, not in the MVP.** Foreign crypto platforms need a licence from SPK (Türkiye's Capital Markets Board) to serve Turkish residents, and unlicensed platforms are blocked. BridgeKey will not route Turkish users to unlicensed providers. Integrating SPK-licensed local exchanges is future work.

---

## Comparing offers

Every offer is shown in the same format:

| Field | Meaning |
|---|---|
| Net payout | Money that actually reaches the user |
| Total fee | Commission, network fee and other costs |
| Exchange rate | Rate applied by the provider |
| Spread vs. Reflector | How far the provider's rate is from the reference rate |
| KYC requirements | Passport, address, ID |
| Bank requirements | Is a local account required? |
| Payout time | Estimated delivery |
| Network | Stellar, Ethereum, etc. |
| Quote expiry | How long the offer is valid |
| Quote type | `live` or `indicative` |

**Eligibility filtering** uses current country, citizenship, residency, ID type, bank account ownership and the USDC network. A country-only filter isn't enough.

---

## Data model

### Provider adapter interface

```ts
interface OffRampProvider {
  readonly id: string;

  getCapabilities(): Promise<ProviderCapabilities>;

  // user, destination, USDC network and amount
  checkEligibility(request: EligibilityRequest): Promise<EligibilityResult>;

  getQuote(request: QuoteRequest): Promise<OffRampQuote>;

  createPayout(request: PayoutRequest): Promise<PayoutResult>;

  getTransactionStatus(transactionId: string): Promise<PayoutStatus>;
}
```

Adding a provider means adding an adapter. Nothing else in the app changes. The full types are in [`packages/core/src/types.ts`](packages/core/src/types.ts).

### Normalized quote

```ts
type OffRampQuote = {
  providerId: string;
  inputAsset: "USDC";
  inputNetwork: string;
  inputAmount: string;

  outputCurrency: string;
  grossPayout: string;
  totalFees: string;
  netPayout: string;
  referenceRate?: string; // from Reflector
  spreadBps?: number;

  payoutMethod: string;
  estimatedArrival: string;
  quoteExpiresAt: string;

  eligibility: {
    supported: boolean;
    passportSupported: boolean;
    localBankRequired: boolean;
    kycLevel: string;
  };

  quoteType: "live" | "indicative";
};
```

### Payout lifecycle

```
CREATED → ELIGIBILITY_CHECK → QUOTE_RECEIVED → AWAITING_APPROVAL
  → ALLOWANCE_ACTIVE → CRYPTO_SENT → CRYPTO_RECEIVED
  → FIAT_PAYOUT_PENDING → COMPLETED
```

Error states: `KYC_REJECTED`, `QUOTE_EXPIRED`, `POLICY_REFUSED`, `CRYPTO_NOT_RECEIVED`, `PAYOUT_FAILED` → `REFUND_PENDING` → `REFUNDED`.

The provider order is created before the owner approves (entering `AWAITING_APPROVAL`). The provider's deposit address and memo only exist once the order does, and the allowance names that address.

Controls in the prototype:

- An idempotency key on every payout, so the same payout can never start twice
- The allowance expires with the quote

Signed provider webhooks and reconciliation with on-chain transfers are planned integration work.

---

## Demo

The [hosted demo](https://bridgekey.berkingurcan.workers.dev/) runs with test funds (`BRIDGEKEY_MODE=sandbox`).

1. Select **Brazil · Pix** as the destination and enter **100 USDC**. The quote shows the estimated BRL payout, fee, and arrival time.
2. Enter `demo@example.com` as the sample Pix key and choose **Review payout**.
3. Choose **Approve**. The browser signs with ML-DSA-65 and the API verifies the signature before the sandbox wallet authorizes the payout.
4. Choose **I sent it (simulate)**. The tracker advances until the sandbox provider reports **Paid**.

The demo automatically tops up the test wallet so the flow can be repeated.

The Soroban verifier exposes `approve_and_grant` on [Stellar Testnet](https://stellar.expert/explorer/testnet/contract/CDHD7A3XGZ7P66FJNILH3I42TQHXJEK4Y7JQJQPU55EMFEBGAJK74JKW). Browser wallet integration and end-to-end provider settlement are still in development. Contract and sandbox wallet tests cover expired allowances, disallowed recipients, and overspending.

---

## Repository layout

```
contracts/
  allowance-verifier/   Soroban: hybrid Ed25519 + ML-DSA-65 allowance approval (soroban-sdk 30)
packages/
  core/                 Types, eligibility engine, quote maths, ranking, payout lifecycle
  pq/                   Allowance XDR encoding and ML-DSA-65 signing (@noble/post-quantum)
  providers/            Adapters: Gaian, SEP-24/38 anchors, Manteca, labelled indicative estimates
  reflector/            Reflector (SEP-40) FX client
  wallet/               Sumback policy builder and encoder, sandbox wallet, Sumback adapter
  agent/                MCP server with the five agent tools
services/
  api/                  Hono API: quotes, one-call cash-out, approve-and-pay, status (Node server and Cloudflare Worker)
apps/
  web/                  Vite + React app: the one-screen cash-out, approve sheet and tracker
docs/
  PLAN.md               Day-by-day build plan to December 20
  decisions/            Architecture decisions (stack, Sumback, ML-DSA)
scripts/
  make-pq-fixture.ts    Cross-language ML-DSA fixture for the contract tests
  cpu-bench.ts          CPU time per API request, for Cloudflare's limits
wrangler.jsonc          Cloudflare Worker: web app + API in one deploy
```

**Working today:** the whole cash-out in sandbox mode, end to end in the browser: eligibility, quotes as you type, one-call cash-out with automatic re-quote inside the tolerance, on-device ML-DSA signing with the what-you-see-is-what-you-sign check, real signature verification, policy-enforced payment, and the live tracker. Also: the `allowance-verifier` contract with `approve_and_grant` (16 tests), the Sumback policy encoder (tested against the contract), and the MCP tools. 63 TypeScript tests. Deploys to Cloudflare Workers as one Worker.

**Stubbed, with TODOs:** Gaian and SEP-24/38 network calls, on-chain confirmation of the owner's `approve_and_grant` transaction, passkey sign-in with Smart Account Kit, WebAuthn PRF to unlock the ML-DSA key, and provider webhooks. See [docs/PLAN.md](docs/PLAN.md).

---

## Getting started

**Requirements:** Node.js 22+ (24 recommended), **npm 11+**, Rust stable. For contract builds: the `wasm32v1-none` target and the Stellar CLI.

```sh
npm install                 # npm 11+ (Node 24 ships it; otherwise: npx npm@11 install)
npm run check               # typecheck + TypeScript tests + contract tests
BRIDGEKEY_MODE=sandbox npm run dev:api    # API on http://localhost:8787
npm run dev:web                          # run in a second terminal, http://localhost:5173
```

The sandbox needs no secrets or provider credentials. `.env.example` includes opt-in settings for the Testnet components. Without Reflector configured, the sandbox uses placeholder rates.

### Stellar Testnet components

No AWS, GCP, Oracle, Fly, or paid database is required:

- **Cloudflare Workers Free:** web app, API and Durable Object state in one Worker.
- **Stellar Testnet:** public Soroban RPC and Horizon; Friendbot funds test accounts for free.
- **Reflector Pulse:** public FX oracle, free read-only simulation.
- **MCP agent:** runs locally on your machine and talks to the deployed Worker over HTTPS.

Already deployed on Stellar Testnet:

- Allowance verifier: `CDHD7A3XGZ7P66FJNILH3I42TQHXJEK4Y7JQJQPU55EMFEBGAJK74JKW`
- Circle USDC SAC: `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`
- Circle USDC issuer: `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`
- Reflector FX oracle: `CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W`

The agent signer was generated locally as `bridgekey-testnet-agent` and uploaded to Cloudflare as `AGENT_SECRET_KEY`:

```text
GCV5H5JIF76PWUQYKBCGL5NYXJMMUJCKCPQ5DTTS6DC4FGVLABSMI33K
```

Fund that address with testnet USDC from the [Circle faucet](https://faucet.circle.com). The provider deposit address must already have a USDC trustline. To recreate the signer, run `stellar keys generate bridgekey-testnet-agent --network testnet --fund`, then set `AGENT_SECRET_KEY` locally or with `npx wrangler secret put AGENT_SECRET_KEY`.

### Deploy to Cloudflare

The web app and the API deploy together as one Cloudflare Worker: static files for the app, a Durable Object for the API and its state ([docs/decisions/0004](docs/decisions/0004-cloudflare.md)).

```sh
npx wrangler login          # once, opens your Cloudflare account in the browser
npm run deploy              # builds the web app, then deploys to https://bridgekey.<your-subdomain>.workers.dev
npm run dev:cf              # optional: the same Worker locally, on http://localhost:8787
```

For a branch Preview, run `npm run build:web && npx wrangler preview`. In Workers Builds, use `npm run build:web` as the build command and `npx wrangler preview` as the non-production deploy command. Each Preview runs the sandbox API with its own `STATE` Durable Object namespace. [Cloudflare Preview configuration](https://developers.cloudflare.com/workers/previews/configuration/)

The [public deployment](https://bridgekey.berkingurcan.workers.dev/) uses `BRIDGEKEY_MODE=sandbox` in `wrangler.jsonc`. The [live API configuration](https://bridgekey.berkingurcan.workers.dev/api/config) reports `walletMode: "sandbox"`.

### Contract

```sh
npm run fixture:pq          # regenerate the ML-DSA fixture after changing the Allowance struct
npm run test:rust           # cargo test
stellar contract build      # needs the wasm32v1-none target
stellar contract deploy --wasm target/wasm32v1-none/release/bridgekey_allowance_verifier.wasm \
  --source <your-key> --network testnet
```

### Agent (MCP)

With the API running:

```sh
claude mcp add bridgekey -- npx tsx packages/agent/src/main.ts   # Claude Code
codex mcp add bridgekey -- npx tsx packages/agent/src/main.ts    # Codex
```

Set `BRIDGEKEY_API_URL=https://bridgekey.berkingurcan.workers.dev/api` in the agent's environment. If you use `request_approval` in the sandbox, set `BRIDGEKEY_WALLET` to the test wallet address stored under `bk.wallet` in the browser's local storage for that site. The MCP server logs tool activity to `GET /api/events`, which the web app shows under **Agent activity**.

---

## Open questions and risks

| Risk | Plan |
|---|---|
| **Provider API access.** Most providers open APIs to verified businesses (KYB), not individual developers | Start with Gaian (self-service) and the SEP-24/38 test anchor. Other providers stay clearly labelled as indicative |
| **Paying providers from the policy wallet.** Providers often match deposits by memo, and Sumback's `Transfer` has no memo field | Prefer providers that give each order its own deposit address (the sandbox works this way). Otherwise test a muxed address, or add a forwarding step |
| **Sumback keeps at most 8 active policies per wallet**, and expired ones still count | `approve_and_grant` takes a `retire` list and revokes finished policies under the same approval |
| **Stellar USDC support varies by provider** | Network is a hard filter. No cross-chain bridge in the MVP |
| **Eligibility rules change** | Rules are stored per provider with a "last verified" date |
| **Security** | Testnet only. Neither BridgeKey nor stellar-agent-auth has been audited |

---

## Roadmap

- More adapters: MoneyGram Ramps, Manteca live, more SEP-24 anchors
- Türkiye through SPK-licensed providers
- Passkey login for the owner (Smart Account Kit), with WebAuthn PRF unlocking the ML-DSA key
- ML-DSA as a native wallet signer
- Zero-knowledge eligibility proofs (prove "I'm eligible" without sharing documents)
- Security audit before any mainnet use

---

## Hackathon

- **Track:** Build Your Bridge (Payments & Remittances)
- **Event:** [Build Your Bridge on Stellar Passport](https://demo.stellarpassport.xyz/hackathons/build-your-bridge-hackathon)

## License

TBD. stellar-agent-auth is Apache-2.0.
