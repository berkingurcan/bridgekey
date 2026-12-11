/**
 * Dependency-free pieces for the browser: strkey addresses and the allowance message, encoded
 * byte for byte as `allowanceMessage` (stellar-sdk) and the contract's `to_xdr` do.
 *
 * Why: the owner's device rebuilds the message from the terms it shows and signs only if it matches
 * what the API sent. What you see is what you sign, without shipping stellar-sdk to the browser.
 */
import type { Allowance } from './allowance.js';

export type { Allowance };

/** Must equal ALLOWANCE_CONTEXT in allowance.ts and CONTEXT in the contract. */
export const ALLOWANCE_CONTEXT_LITE = new TextEncoder().encode('bridgekey/allowance/v1');

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const VERSION = { account: 6 << 3, contract: 2 << 3 } as const;
export type AddressKind = keyof typeof VERSION;

function crc16xmodem(bytes: Uint8Array): number {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(text: string): Uint8Array {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of text) {
    const index = ALPHABET.indexOf(char);
    if (index === -1) throw new RangeError('Not a Stellar address');
    value = ((value << 5) | index) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

export function encodeStrKey(kind: AddressKind, key: Uint8Array): string {
  if (key.length !== 32) throw new RangeError('Key must be 32 bytes');
  const body = new Uint8Array(33);
  body[0] = VERSION[kind];
  body.set(key, 1);
  const crc = crc16xmodem(body);
  const full = new Uint8Array(35);
  full.set(body);
  full[33] = crc & 0xff;
  full[34] = crc >> 8;
  return base32Encode(full);
}

/** G... (account) or C... (contract) address to its kind and 32-byte key. Checks the checksum. */
export function decodeStrKey(address: string): { kind: AddressKind; key: Uint8Array } {
  if (address.length !== 56) throw new RangeError('Not a Stellar address');
  const full = base32Decode(address);
  if (full.length !== 35) throw new RangeError('Not a Stellar address');
  const body = full.subarray(0, 33);
  const crc = crc16xmodem(body);
  if (full[33] !== (crc & 0xff) || full[34] !== crc >> 8) throw new RangeError('Address checksum does not match');
  const kind = (Object.keys(VERSION) as AddressKind[]).find((k) => VERSION[k] === body[0]);
  if (!kind) throw new RangeError('Only G... and C... addresses are supported');
  return { kind, key: body.slice(1) };
}

/** Minimal XDR writer for the ScVal shapes the allowance uses. */
class Writer {
  private readonly parts: number[] = [];
  u32(n: number) {
    this.parts.push((n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff);
  }
  u64(n: bigint) {
    const v = BigInt.asUintN(64, n);
    for (let shift = 56n; shift >= 0n; shift -= 8n) this.parts.push(Number((v >> shift) & 0xffn));
  }
  i128(n: bigint) {
    const v = BigInt.asUintN(128, n);
    this.u64(v >> 64n); // hi (int64, two's complement)
    this.u64(v & 0xffff_ffff_ffff_ffffn); // lo
  }
  opaque(bytes: Uint8Array) {
    this.u32(bytes.length);
    this.parts.push(...bytes);
    while (this.parts.length % 4) this.parts.push(0);
  }
  raw(bytes: Uint8Array) {
    this.parts.push(...bytes);
  }
  bytes() {
    return new Uint8Array(this.parts);
  }
}

// ScVal discriminants (Stellar-contract.x)
const SCV = { U32: 3, U64: 5, I128: 10, BYTES: 13, SYMBOL: 15, MAP: 17, ADDRESS: 18 } as const;

type Field = (w: Writer) => void;
const u32: (n: number) => Field = (n) => (w) => { w.u32(SCV.U32); w.u32(n); };
const u64: (n: bigint) => Field = (n) => (w) => { w.u32(SCV.U64); w.u64(n); };
const i128: (n: bigint) => Field = (n) => (w) => { w.u32(SCV.I128); w.i128(n); };
const bytes: (b: Uint8Array) => Field = (b) => (w) => { w.u32(SCV.BYTES); w.opaque(b); };
const symbol: (s: string) => Field = (s) => (w) => {
  if (!/^[A-Za-z0-9_]{1,32}$/.test(s)) throw new RangeError(`Not a Soroban symbol: ${s}`);
  w.u32(SCV.SYMBOL);
  w.opaque(new TextEncoder().encode(s));
};
const address: (a: string) => Field = (a) => (w) => {
  const { kind, key } = decodeStrKey(a);
  w.u32(SCV.ADDRESS);
  if (kind === 'account') {
    w.u32(0); // SC_ADDRESS_TYPE_ACCOUNT
    w.u32(0); // PUBLIC_KEY_TYPE_ED25519
  } else {
    w.u32(1); // SC_ADDRESS_TYPE_CONTRACT
  }
  w.raw(key);
};

/** The exact bytes the owner signs. Equal to `allowanceMessage` in allowance.ts. */
export function allowanceMessageLite(a: Allowance): Uint8Array {
  if (a.quoteId.length !== 32) throw new RangeError('quoteId must be 32 bytes');
  const fields: Array<[string, Field]> = [
    ['asset', address(a.asset)],
    ['expires_at', u64(a.expiresAt)],
    ['max_amount', i128(a.maxAmount)],
    ['min_net_payout', i128(a.minNetPayout)],
    ['nonce', u64(a.nonce)],
    ['payout_currency', symbol(a.payoutCurrency)],
    ['provider', address(a.provider)],
    ['quote_id', bytes(a.quoteId)],
    ['version', u32(a.version)],
    ['wallet', address(a.wallet)],
  ];
  fields.sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0));
  const w = new Writer();
  w.u32(SCV.MAP);
  w.u32(1); // the map is present (SCMap* is optional in XDR)
  w.u32(fields.length);
  for (const [key, write] of fields) {
    symbol(key)(w);
    write(w);
  }
  return w.bytes();
}

/** The allowance as the API sends it in JSON (amounts as decimal strings, quote id as hex). */
export type AllowanceJson = { [K in keyof Allowance]: string | number };

export function allowanceFromJson(json: AllowanceJson): Allowance {
  const quoteIdHex = String(json.quoteId);
  if (!/^[0-9a-f]{64}$/i.test(quoteIdHex)) throw new RangeError('quoteId must be 32 bytes of hex');
  const quoteId = new Uint8Array(32);
  for (let i = 0; i < 32; i++) quoteId[i] = parseInt(quoteIdHex.slice(i * 2, i * 2 + 2), 16);
  return {
    version: Number(json.version),
    wallet: String(json.wallet),
    provider: String(json.provider),
    asset: String(json.asset),
    maxAmount: BigInt(json.maxAmount),
    minNetPayout: BigInt(json.minNetPayout),
    payoutCurrency: String(json.payoutCurrency),
    quoteId,
    expiresAt: BigInt(json.expiresAt),
    nonce: BigInt(json.nonce),
  };
}

export function hexToBytes(hex: string): Uint8Array {
  if (!/^(?:[0-9a-f]{2})*$/i.test(hex)) throw new RangeError('Not hex');
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (const b of bytes) out += b.toString(16).padStart(2, '0');
  return out;
}

export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}
