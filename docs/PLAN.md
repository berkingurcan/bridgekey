# Build plan: December 10–20, 2026

Submission deadline: **December 20**. Four workstreams that can run in parallel. Put a name on each.

**Status, December 10:** the full cash-out runs end to end in sandbox mode (test money): one-screen web flow,
`POST /cashout`, `POST /payouts/:id/approve` (real ML-DSA verification, then payment), tracker. The contract has
`approve_and_grant`. What is left is the network: provider APIs, Sumback on Testnet, passkeys.

| Workstream | Owner | Scope |
|---|---|---|
| A. Providers | _name_ | Gaian adapter, SEP-24/38 adapter against the SDF test anchor |
| B. Wallet and contracts | _name_ | Sumback wiring, allowance-verifier deploy, ML-DSA signing in the browser |
| C. API and agent | _name_ | API endpoints, MCP tools, payout lifecycle, webhooks |
| D. Web and demo | _name_ | Approval page, quote screen polish, demo video, README |

## Day 1 (Dec 10–11): de-risk

These answers decide the rest of the plan. Do them first.

- [ ] **Gaian:** create a self-service account, get sandbox keys, confirm the HMAC signing format (`packages/providers/src/gaian.ts`), and confirm Stellar Testnet support and per-country rules.
- [ ] **Memo test:** from a Sumback Testnet wallet, send a test-asset payment to an address that needs a memo. Can the wallet do it? If not, decide: forwarding account, muxed address, or a Sumback change. See docs/decisions/0002.
- [ ] **SEP-10 account:** the Sumback wallet is a contract (C...). Check whether the test anchor accepts SEP-10 auth from the owner's G account while the USDC comes from the wallet, or supports SEP-45.
- [ ] **Deploy** `contracts/allowance-verifier` to Testnet (`stellar contract build && stellar contract deploy`). Record the contract ID in `.env.example` and the README.
- [ ] **Reflector:** find the Testnet FX oracle address and confirm BRL, PHP, THB, VND feeds.

## Days 2–4 (Dec 12–14): one payout end to end

- [ ] A: Gaian `getQuote`, `createPayout`, `getTransactionStatus`
- [ ] A: SEP-38 `getQuote` and SEP-24 interactive withdrawal against `testanchor.stellar.org`
- [ ] B: vendor stellar-agent-auth, implement `SumbackWallet.balance` and `transfer`
- [x] B: browser ML-DSA key generation and signing (background keygen, encrypted in IndexedDB)
- [x] B: one-prompt `approve_and_grant` (key + allowance + Sumback policy + retire) with tests
- [ ] B: passkey sign-in (Smart Account Kit) and submitting `approve_and_grant` from the browser
- [ ] C: `SumbackWallet.confirmApproval` reads the tx and the `PolicyGranted` event; `transfer` calls Sumback `execute`
- [x] C: `POST /cashout` (one call: re-quote within tolerance, order, allowance, policy) and approve-then-pay
- [x] D: approve sheet in plain words, inside the one-screen flow, plus the live tracker

## Days 5–7 (Dec 15–17): agent and polish

- [ ] C: MCP agent tested in Claude Code against the running API
- [x] C: status polling (provider status advanced stage by stage)
- [ ] C: webhooks, reconciliation with the ledger
- [ ] D: refusal demo (over limit, unapproved provider, expired allowance)
- [ ] B: measure ML-DSA verification cost on Testnet, record it in docs

## Days 8–9 (Dec 18–19): submission

- [ ] README: final "Getting started" commands, contract IDs, Testnet transaction links
- [ ] Demo video (2–3 minutes)
- [ ] Every team member has a Stellar Passport builder profile with GitHub connected
- [ ] Repo public and linked on Stellar Passport

## Day 10 (Dec 20): buffer
