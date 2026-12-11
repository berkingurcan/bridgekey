import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { ALLOWANCE_CONTEXT, allowanceMessage, type Allowance } from './allowance.js';

/** Sizes from FIPS 204, matching soroban-sdk's `ml_dsa_65_verify` (BytesN<1952>, BytesN<3309>). */
export const ML_DSA_65 = { publicKeyBytes: 1952, secretKeyBytes: 4032, signatureBytes: 3309 } as const;

export interface PqKeyPair {
  publicKey: Uint8Array;
  secretKey: Uint8Array;
}

/** New ML-DSA-65 key pair. Pass a 32-byte seed only for tests and fixtures. */
export function generateKeyPair(seed?: Uint8Array): PqKeyPair {
  return ml_dsa65.keygen(seed);
}

export interface SignOptions {
  /** Deterministic signature (no extra randomness). Use for fixtures only. */
  deterministic?: boolean;
}

/** Signs the allowance with pure ML-DSA-65 and the BridgeKey context string. */
export function signAllowance(allowance: Allowance, secretKey: Uint8Array, options: SignOptions = {}): Uint8Array {
  return ml_dsa65.sign(allowanceMessage(allowance), secretKey, {
    context: ALLOWANCE_CONTEXT,
    ...(options.deterministic ? { extraEntropy: false as const } : {}),
  });
}

/** Off-chain check of the same signature the contract verifies on-chain. */
export function verifyAllowance(allowance: Allowance, signature: Uint8Array, publicKey: Uint8Array): boolean {
  return ml_dsa65.verify(signature, allowanceMessage(allowance), publicKey, { context: ALLOWANCE_CONTEXT });
}
