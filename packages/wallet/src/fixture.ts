import { StrKey } from '@stellar/stellar-sdk';
import type { ServiceAgent } from './policy.js';

/** Fixed values shared by the TypeScript tests and the generated Rust fixture. */
export const FIXTURE_NOW = 1_699_999_940n;

export const fixtureAgent: ServiceAgent = {
  agentId: 7n,
  revision: 1n,
  signer: StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 4)),
  verificationProvider: StrKey.encodeContract(Buffer.alloc(32, 5)),
  requiredChecks: ['Metadata', 'SignerAccount'],
  maxAssessmentAge: 2_592_000n,
  maxRiskScore: 30,
};
