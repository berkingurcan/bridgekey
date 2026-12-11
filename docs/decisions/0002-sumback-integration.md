# 0002: Sumback (stellar-agent-auth) as the policy wallet

**Status:** accepted, 2026-12-10. Open questions below.

## Decision

BridgeKey reuses the Sumback policy wallet from [stellar-agent-auth](https://github.com/CenekSanzak/stellar-agent-auth)
(Apache-2.0) instead of writing its own. The agent pays providers through it; the wallet contract enforces the limits.

For each cash-out, BridgeKey proposes the narrowest Sumback policy (`packages/wallet/src/policy.ts`):

| Sumback `Policy` field | Value |
|---|---|
| `policy_id` | the allowance hash, which ties the policy to the signed allowance |
| `assets` | one `AssetLimit`: USDC, `per_transaction = per_day = total = allowance.max_amount` |
| `allowed_recipients` | the provider's deposit address only |
| `valid_after` / `valid_until` | now / the allowance's expiry |
| `action_kinds` | `Transfer` only |
| `service` | `Disabled` |

Agent identity, verification provider and risk threshold come from the agent's registration in Sumback.

`buildSumbackPolicy` builds it and `policyToScVal` encodes it as Soroban expects (struct = map sorted by field name,
unit enum = `[Symbol]`, `Option` = value or void). A fixture test decodes those exact bytes in the contract.

## Approving it with the same prompt as the ML-DSA allowance

`approve_policy` is owner-only (`owner.require_auth()`). The owner should approve once, not twice, so the
allowance-verifier's `approve_and_grant` calls `approve_policy` itself, under the owner's authorization for
`approve_and_grant`. One authorization entry covers both (tested with an explicit auth tree). Before calling Sumback,
the contract checks the policy is no wider than the signed allowance and refuses it otherwise (`PolicyMismatch`).

**Eight active policies.** Sumback allows at most 8 active policies per wallet (`MAX_ACTIVE_POLICIES`) and does not
prune expired ones. `approve_and_grant` takes a `retire` list (up to 8 policy hashes) and calls `revoke_policy` on each
inside the same authorization. The client passes the hashes of finished cash-outs.

## Without a network: the sandbox wallet

`SandboxWallet` (`packages/wallet/src/sandbox.ts`) plays both on-chain parts in-process for test money: the
allowance-verifier's checks (key registration, real ML-DSA-65 verification, nonce, expiry, policy within allowance) and
Sumback's checks on `execute` (recipient, asset, per-payment and total limits, validity window). It pays into a
`SandboxLedger`, never a real chain. Both it and `SumbackWallet` implement `WalletGateway`, so the API does not change
between sandbox and Testnet.

## How to link it

stellar-agent-auth's packages are private (not published to npm). Add the repo as a submodule and add its packages to
the workspace:

```sh
git submodule add https://github.com/CenekSanzak/stellar-agent-auth vendor/stellar-agent-auth
# then add "vendor/stellar-agent-auth/packages/*" to "workspaces" in package.json
```

Contract entry points BridgeKey uses (`contracts/smart-wallet/src/lib.rs`): `balance`, `approve_policy` (owner),
`execute` (agent), `policy_state`, `revoke_policy`.

## Open questions (day 1)

1. **Memos.** Providers match deposits by memo. Sumback's `Transfer` has `asset`, `recipient`, `amount` and no memo.
   Preferred: providers that give each order its own deposit address (the sandbox provider does this). Otherwise a
   muxed recipient address if the provider accepts it, a forwarding account that adds the memo, or a Sumback change.
2. **SEP-10 identity.** The wallet is a contract address. Anchors authenticate G accounts (SEP-10) or contracts (SEP-45).
3. **On-chain link to the ML-DSA approval.** Done for the grant: the policy can only be approved through
   `approve_and_grant`, which checks the ML-DSA allowance first. A stronger version also makes the wallet check it on
   each `execute` (a Sumback change). Stretch goal.
4. **Passkey owner.** Sumback's owner is a generic `Address`, so a passkey smart account should work as owner.
   Untested.

## What counts as prior work

Everything under stellar-agent-auth is prior work and is labelled as such in the README. BridgeKey's hackathon work is
everything in this repository.
