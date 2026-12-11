import { describe, expect, it } from 'vitest';
import { StrKey } from '@stellar/stellar-sdk';
import { ALLOWANCE_CONTEXT, allowanceMessage, type Allowance } from '../src/index.js';
import {
  ALLOWANCE_CONTEXT_LITE,
  allowanceFromJson,
  allowanceMessageLite,
  bytesToHex,
  decodeStrKey,
  encodeStrKey,
  hexToBytes,
} from '../src/lite.js';
import { fixtureAllowance } from '../src/fixture.js';

const random = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n));

describe('strkey (lite)', () => {
  it('matches stellar-sdk for accounts and contracts, both ways', () => {
    for (let i = 0; i < 50; i++) {
      const key = random(32);
      const g = StrKey.encodeEd25519PublicKey(Buffer.from(key));
      const c = StrKey.encodeContract(Buffer.from(key));
      expect(encodeStrKey('account', key)).toBe(g);
      expect(encodeStrKey('contract', key)).toBe(c);
      expect(decodeStrKey(g)).toEqual({ kind: 'account', key });
      expect(decodeStrKey(c)).toEqual({ kind: 'contract', key });
    }
  });

  it('rejects a mistyped address', () => {
    const g = fixtureAllowance.provider;
    const typo = g.slice(0, 10) + (g[10] === 'A' ? 'B' : 'A') + g.slice(11);
    expect(() => decodeStrKey(typo)).toThrow();
  });
});

describe('allowance message (lite)', () => {
  it('is byte for byte the stellar-sdk message, for the fixture and random allowances', () => {
    expect(bytesToHex(allowanceMessageLite(fixtureAllowance))).toBe(bytesToHex(allowanceMessage(fixtureAllowance)));
    for (let i = 0; i < 25; i++) {
      const a: Allowance = {
        version: 1,
        wallet: StrKey.encodeContract(Buffer.from(random(32))),
        provider: i % 2 ? StrKey.encodeEd25519PublicKey(Buffer.from(random(32))) : StrKey.encodeContract(Buffer.from(random(32))),
        asset: StrKey.encodeContract(Buffer.from(random(32))),
        maxAmount: BigInt(Math.floor(Math.random() * 1e12)) * 10_000_000n,
        minNetPayout: BigInt(Math.floor(Math.random() * 1e9)),
        payoutCurrency: ['BRL', 'PHP', 'THB', 'VND'][i % 4]!,
        quoteId: random(32),
        expiresAt: 1_800_000_000n + BigInt(i),
        nonce: BigInt(Date.now()) * 1000n + BigInt(i),
      };
      expect(bytesToHex(allowanceMessageLite(a))).toBe(bytesToHex(allowanceMessage(a)));
    }
  });

  it('round-trips the JSON the API sends', () => {
    const json = {
      ...fixtureAllowance,
      maxAmount: fixtureAllowance.maxAmount.toString(),
      minNetPayout: fixtureAllowance.minNetPayout.toString(),
      expiresAt: fixtureAllowance.expiresAt.toString(),
      nonce: fixtureAllowance.nonce.toString(),
      quoteId: bytesToHex(fixtureAllowance.quoteId),
    };
    expect(allowanceFromJson(json)).toEqual(fixtureAllowance);
    expect(hexToBytes(bytesToHex(fixtureAllowance.quoteId))).toEqual(fixtureAllowance.quoteId);
  });

  it('uses the same context string as the signer and the contract', () => {
    expect(ALLOWANCE_CONTEXT_LITE).toEqual(ALLOWANCE_CONTEXT);
  });
});
