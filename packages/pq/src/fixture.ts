import { StrKey } from '@stellar/stellar-sdk';
import { ALLOWANCE_VERSION, quoteIdHash, type Allowance } from './allowance.js';

/**
 * Fixed values shared by the TypeScript tests and the generated Rust fixture,
 * so both sides sign and verify exactly the same allowance.
 */
export const FIXTURE_SEED = new Uint8Array(32).fill(0x42);

export const fixtureAllowance: Allowance = {
  version: ALLOWANCE_VERSION,
  wallet: StrKey.encodeContract(Buffer.alloc(32, 1)),
  provider: StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 2)),
  asset: StrKey.encodeContract(Buffer.alloc(32, 3)),
  maxAmount: 5_000_000_000n, // 500 USDC
  minNetPayout: 272_250n, // R$ 2,722.50
  payoutCurrency: 'BRL',
  quoteId: quoteIdHash('fixture-quote-1'),
  expiresAt: 1_800_000_000n,
  nonce: 1n,
};
