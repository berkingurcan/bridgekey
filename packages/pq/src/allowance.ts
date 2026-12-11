import { sha256 } from '@noble/hashes/sha2.js';
import { Address, nativeToScVal, xdr } from '@stellar/stellar-sdk';

export const ALLOWANCE_VERSION = 1;

/** ML-DSA context string (FIPS 204 domain separation). Must match `CONTEXT` in the allowance-verifier contract. */
export const ALLOWANCE_CONTEXT = new TextEncoder().encode('bridgekey/allowance/v1');

/**
 * What the owner approves before the agent may move money.
 * Mirrors the `Allowance` contracttype in contracts/allowance-verifier field for field.
 */
export interface Allowance {
  version: number;
  /** Sumback policy wallet, C... */
  wallet: string;
  /** Provider's deposit address, G... or C... */
  provider: string;
  /** USDC Stellar Asset Contract, C... */
  asset: string;
  /** Most USDC the agent may send, in stroops (7 decimals). */
  maxAmount: bigint;
  /** Least the user must receive, in payout-currency minor units. */
  minNetPayout: bigint;
  /** ISO 4217 code, e.g. "BRL". Encoded as a Soroban Symbol. */
  payoutCurrency: string;
  /** sha256 of the provider's quote id, 32 bytes. */
  quoteId: Uint8Array;
  /** Unix seconds. */
  expiresAt: bigint;
  /** Unique per owner; the contract rejects a reused nonce. */
  nonce: bigint;
}

/**
 * A Soroban `#[contracttype]` struct encodes as an ScMap keyed by its field names (Symbols), sorted by key.
 * Keep the keys in snake_case exactly as the Rust struct declares them.
 */
export function allowanceToScVal(allowance: Allowance): xdr.ScVal {
  if (allowance.quoteId.length !== 32) throw new RangeError('quoteId must be 32 bytes');
  const fields: Array<[string, xdr.ScVal]> = [
    ['asset', new Address(allowance.asset).toScVal()],
    ['expires_at', nativeToScVal(allowance.expiresAt, { type: 'u64' })],
    ['max_amount', nativeToScVal(allowance.maxAmount, { type: 'i128' })],
    ['min_net_payout', nativeToScVal(allowance.minNetPayout, { type: 'i128' })],
    ['nonce', nativeToScVal(allowance.nonce, { type: 'u64' })],
    ['payout_currency', nativeToScVal(allowance.payoutCurrency, { type: 'symbol' })],
    ['provider', new Address(allowance.provider).toScVal()],
    ['quote_id', xdr.ScVal.scvBytes(Buffer.from(allowance.quoteId))],
    ['version', nativeToScVal(allowance.version, { type: 'u32' })],
    ['wallet', new Address(allowance.wallet).toScVal()],
  ];
  fields.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return xdr.ScVal.scvMap(fields.map(([key, val]) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val })));
}

/** The exact bytes that get signed: the allowance's ScVal XDR, as the contract's `to_xdr` produces it. */
export function allowanceMessage(allowance: Allowance): Uint8Array {
  return new Uint8Array(allowanceToScVal(allowance).toXDR());
}

/** sha256 of the message. The contract stores approved allowances under this hash. */
export function allowanceHash(allowance: Allowance): Uint8Array {
  return sha256(allowanceMessage(allowance));
}

/** Hashes a provider's quote id into the 32-byte form the allowance carries. */
export function quoteIdHash(providerQuoteId: string): Uint8Array {
  return sha256(new TextEncoder().encode(providerQuoteId));
}

export function toHex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('hex');
}
