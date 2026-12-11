import { describe, expect, it } from 'vitest';
import {
  allowanceHash,
  allowanceMessage,
  generateKeyPair,
  ML_DSA_65,
  signAllowance,
  verifyAllowance,
} from '../src/index.js';
import { FIXTURE_SEED, fixtureAllowance } from '../src/fixture.js';

describe('ML-DSA-65 allowance signing', () => {
  const keys = generateKeyPair(FIXTURE_SEED);

  it('produces keys and signatures in the sizes Soroban expects', () => {
    const signature = signAllowance(fixtureAllowance, keys.secretKey);
    expect(keys.publicKey).toHaveLength(ML_DSA_65.publicKeyBytes);
    expect(signature).toHaveLength(ML_DSA_65.signatureBytes);
  });

  it('verifies a valid signature', () => {
    const signature = signAllowance(fixtureAllowance, keys.secretKey);
    expect(verifyAllowance(fixtureAllowance, signature, keys.publicKey)).toBe(true);
  });

  it('rejects a signature after any term changes', () => {
    const signature = signAllowance(fixtureAllowance, keys.secretKey);
    const tampered = { ...fixtureAllowance, maxAmount: fixtureAllowance.maxAmount + 1n };
    expect(verifyAllowance(tampered, signature, keys.publicKey)).toBe(false);
  });

  it('rejects a signature from another key', () => {
    const other = generateKeyPair(new Uint8Array(32).fill(0x07));
    const signature = signAllowance(fixtureAllowance, other.secretKey);
    expect(verifyAllowance(fixtureAllowance, signature, keys.publicKey)).toBe(false);
  });

  it('is deterministic when asked, for fixtures', () => {
    const a = signAllowance(fixtureAllowance, keys.secretKey, { deterministic: true });
    const b = signAllowance(fixtureAllowance, keys.secretKey, { deterministic: true });
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  });

  it('encodes the allowance as a sorted ScMap and hashes it', () => {
    expect(allowanceMessage(fixtureAllowance).length).toBeGreaterThan(0);
    expect(allowanceHash(fixtureAllowance)).toHaveLength(32);
  });
});
