import { verifyAllowance } from '@bridgekey/pq';
import type { ApprovalProof, TransferRequest, TransferResult, WalletGateway } from './gateway.js';
import { ApprovalError } from './gateway.js';
import { policyHash as hashPolicy, policyWithinAllowance, type ServiceAgent } from './policy.js';

export interface SumbackConfig {
  network: 'testnet' | 'mainnet';
  rpcUrl: string;
  networkPassphrase: string;
  allowanceVerifier: string;
  agent: ServiceAgent;
}

/**
 * Sumback wallet adapter, for Testnet and Mainnet.
 *
 * Confirm: verifies the ML-DSA-65 allowance signature and policy locally (real crypto). When a
 * passkey/on-chain approve_and_grant tx hash is provided, it should also be confirmed on-chain (TODO).
 * Transfer: requires stellar-agent-auth agent execution wiring (TODO).
 */
export class SumbackWallet implements WalletGateway {
  readonly mode: 'testnet' | 'mainnet';
  private readonly keys = new Map<string, Uint8Array>();
  private readonly usedNonces = new Set<string>();

  constructor(private readonly config: SumbackConfig) {
    this.mode = config.network;
  }

  async confirmApproval(proof: ApprovalProof): Promise<{ policyHash: string }> {
    const { allowance, policy, signature, publicKey } = proof;
    const registered = this.keys.get(allowance.wallet);
    if (registered && publicKey && !same(registered, publicKey)) {
      throw new ApprovalError('KeyMismatch', 'A different quantum-safe key is already registered for this wallet');
    }
    const key = registered ?? publicKey;
    if (!key) throw new ApprovalError('KeyNotSet', 'No quantum-safe key registered for this wallet yet');
    const nonceKey = `${allowance.wallet}:${allowance.nonce}`;
    if (this.usedNonces.has(nonceKey)) throw new ApprovalError('NonceUsed', 'This approval was already used');
    if (!verifyAllowance(allowance, signature, key)) throw new ApprovalError('BadSignature', 'The quantum-safe signature does not match');
    if (!policyWithinAllowance(policy, allowance)) {
      throw new ApprovalError('PolicyMismatch', 'The wallet policy would allow more than you approved');
    }
    // TODO: when proof.txHash is present, confirm approve_and_grant on Stellar RPC and read PolicyGranted.
    if (!registered) this.keys.set(allowance.wallet, key);
    this.usedNonces.add(nonceKey);
    return { policyHash: hashPolicy(policy) };
  }

  async transfer(_request: TransferRequest): Promise<TransferResult> {
    throw new Error(`SumbackWallet.transfer not wired for ${this.config.network}; send USDC from the approved wallet to the deposit address.`);
  }
}

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

