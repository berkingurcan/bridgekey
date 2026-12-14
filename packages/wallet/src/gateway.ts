import type { Allowance } from '@bridgekey/pq';
import type { SumbackPolicy } from './policy.js';

/** What the owner's approval carries back to the API. */
export interface ApprovalProof {
  allowance: Allowance;
  policy: SumbackPolicy;
  /** ML-DSA-65 signature over the allowance message. */
  signature: Uint8Array;
  /** The owner's ML-DSA-65 public key. Needed the first time only; afterwards the registered key is used. */
  publicKey?: Uint8Array;
  /** Hash of the owner's `approve_and_grant` transaction, when it went on-chain. */
  txHash?: string;
}

/** Why an approval was not accepted. Codes follow the allowance-verifier contract's errors. */
export type ApprovalErrorCode = 'KeyNotSet' | 'Expired' | 'NonceUsed' | 'BadSignature' | 'PolicyMismatch' | 'KeyMismatch' | 'NotConfirmed';

export class ApprovalError extends Error {
  constructor(readonly code: ApprovalErrorCode, message: string) {
    super(message);
    this.name = 'ApprovalError';
  }
}

export interface TransferRequest {
  policyHash: string;
  /** Where the USDC comes from (the user's wallet). */
  from: string;
  asset: string;
  recipient: string;
  /** Stroops. */
  amount: bigint;
}

export interface TransferResult {
  txHash: string;
  /** Wallet refusal code when the policy blocks the payment. */
  refused?: string;
}

/** What BridgeKey needs from a policy wallet. Sumback is the real one; SandboxWallet stands in without a network. */
export interface WalletGateway {
  readonly mode: 'sandbox' | 'testnet' | 'mainnet';
  /** Confirms the owner's approval took effect and returns the hash of the policy it granted. Throws ApprovalError. */
  confirmApproval(proof: ApprovalProof): Promise<{ policyHash: string }>;
  /** Pays as the agent, inside an approved policy. The wallet decides; a refusal comes back in `refused`. */
  transfer(request: TransferRequest): Promise<TransferResult>;
}
