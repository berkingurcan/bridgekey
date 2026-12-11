# 0003: Hybrid ML-DSA-65 allowance approval

**Status:** accepted, 2026-12-10

## Decision

The owner approves each cash-out with **two** signatures, checked by `contracts/allowance-verifier`:

1. a classical Stellar authorization (`owner.require_auth()`), and
2. an **ML-DSA-65** signature over the allowance, verified with `env.crypto().ml_dsa_65_verify`
   (soroban-sdk 30, Protocol 30 / CAP-87).

**Signed message:** the allowance's Soroban XDR (`allowance.to_xdr(&env)`), with the FIPS 204 context string
`bridgekey/allowance/v1`. Signing the XDR means the contract re-derives the message from the same struct it stores,
so there is no separate hashing scheme to keep in sync.

**Off-chain:** `packages/pq` builds the same XDR with `@stellar/stellar-sdk` (an ScMap keyed by the struct's field
names, sorted) and signs with `@noble/post-quantum` (`ml_dsa65.sign(msg, secretKey, { context })`).

**Proof they agree:** `npm run fixture:pq` writes a deterministic key, message and signature into
`contracts/allowance-verifier/fixtures`. The Rust test checks that `to_xdr` equals the TypeScript message byte for byte,
then verifies the signature with the Soroban host. The same fixture carries the Sumback policy as the API encodes it;
the contract decodes it, re-encodes it byte for byte, accepts it in `approve_and_grant`, and hashes it the same.

## Parameters

| | Bytes |
|---|---|
| ML-DSA-65 public key | 1952 |
| ML-DSA-65 signature | 3309 |

ML-DSA-65 (NIST category 3) rather than 44: an approval key is long-lived.

## One prompt for the owner: `approve_and_grant`

`approve_and_grant(owner, pq_key: Option, allowance, signature, policy, retire)` does, under one `owner.require_auth()`:
register the ML-DSA key if none is set (and refuse a different one: `KeyMismatch`), verify the allowance, check the
Sumback policy against it (`PolicyMismatch`), revoke up to 8 finished policies, and call Sumback's `approve_policy`.
It returns the allowance hash and the policy hash and publishes `PolicyGranted`. `set_pq_key` and `approve` remain for
use without Sumback.

## What you see is what you sign

The browser does not sign bytes it cannot read. `packages/pq/src/lite.ts` is a dependency-free encoder (strkey and the
allowance ScMap, about 200 lines) that produces the same bytes as stellar-sdk (tested on the fixture and random
allowances). The web app rebuilds the message from the terms it shows, compares it with the API's `messageHex`, and
checks the wallet, the amount typed and the currency. Any difference: it refuses to sign.

## Key on the device

Generated in the background on first visit. Stored in IndexedDB as an AES-GCM-encrypted 32-byte seed; the AES key is a
non-extractable WebCrypto key, so scripts can use it but not read it out. The secret key exists in memory only while
signing. The ML-DSA code (`@noble/post-quantum`, about 9 KB gzipped) loads on demand. Next: derive the AES key from the
passkey's WebAuthn PRF output, so the one passkey prompt also unlocks the ML-DSA key.

## Rules the contract enforces

- An ML-DSA key must be registered first (`set_pq_key`, or `pq_key` in `approve_and_grant`; owner auth).
- `version` must be 1. `max_amount > 0`, `min_net_payout >= 0`.
- `expires_at` must be in the future.
- A nonce can be used once per owner.
- Approved allowances are stored under `sha256(xdr)`. `is_active(hash)` is true until expiry.

## Limits

- This protects the approval, not the account: Stellar accounts and the network still use Ed25519.
- It does not guarantee the fiat payout.
- ML-DSA verification is much heavier than Ed25519. Measure the fee on Testnet before the demo.
- Key storage in the browser is the weak point. The seed is encrypted under a non-extractable key, but a script running
  in the page can still ask it to sign. Passkey (PRF) wrapping is the next step; hardware storage is future work.
