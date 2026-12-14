import type { SandboxLedger } from '@bridgekey/core';
import { verifyAllowance } from '@bridgekey/pq';
import { ApprovalError, type ApprovalProof, type TransferRequest, type TransferResult, type WalletGateway } from './gateway.js';
import { policyHash, policyWithinAllowance, type SumbackPolicy } from './policy.js';

export interface GrantedPolicy {
  policy: SumbackPolicy;
  spent: bigint;
}

export interface SandboxWalletSnapshot {
  keys: Array<[string, Uint8Array]>;
  usedNonces: string[];
  policies: Array<[string, GrantedPolicy]>;
  funded: string[];
}

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * TEST MONEY ONLY.
 *
 * Plays both on-chain parts in-process when no network is available:
 * - the allowance-verifier's `approve_and_grant`: one registered ML-DSA key per wallet, a real
 *   ML-DSA-65 signature check, unused nonce, expiry, and the policy-within-allowance test;
 * - the Sumback wallet's policy check on `execute`: recipient, asset, per-payment and total limits, validity window.
 * Payments go to a SandboxLedger, never to a real chain.
 */
export class SandboxWallet implements WalletGateway {
  readonly mode = 'sandbox' as const;
  private readonly keys = new Map<string, Uint8Array>();
  private readonly usedNonces = new Set<string>();
  private readonly policies = new Map<string, GrantedPolicy>();
  private readonly funded = new Set<string>();

  constructor(
    private readonly ledger: SandboxLedger,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Give a new wallet some starting test USDC (once). */
  ensureFunded(asset: string, wallet: string, amount: bigint): bigint {
    const key = `${asset}:${wallet}`;
    if (!this.funded.has(key) && this.ledger.balance(asset, wallet) === 0n) {
      this.ledger.mint(asset, wallet, amount);
      this.funded.add(key);
    } else {
      this.funded.add(key);
    }
    return this.ledger.balance(asset, wallet);
  }

  balance(asset: string, wallet: string): bigint {
    return this.ledger.balance(asset, wallet);
  }

  snapshot(): SandboxWalletSnapshot {
    return { keys: [...this.keys], usedNonces: [...this.usedNonces], policies: [...this.policies], funded: [...this.funded] };
  }

  restore(snapshot: SandboxWalletSnapshot): void {
    this.keys.clear();
    this.usedNonces.clear();
    this.policies.clear();
    this.funded.clear();
    for (const [wallet, key] of snapshot.keys) this.keys.set(wallet, key);
    for (const nonce of snapshot.usedNonces) this.usedNonces.add(nonce);
    for (const [hash, granted] of snapshot.policies) this.policies.set(hash, granted);
    for (const f of snapshot.funded ?? []) this.funded.add(f);
  }

  private nowSeconds(): bigint {
    return BigInt(Math.floor(this.now().getTime() / 1000));
  }

  async confirmApproval(proof: ApprovalProof): Promise<{ policyHash: string }> {
    const { allowance, policy, signature, publicKey } = proof;
    const registered = this.keys.get(allowance.wallet);
    if (registered && publicKey && !same(registered, publicKey)) {
      throw new ApprovalError('KeyMismatch', 'A different quantum-safe key is already registered for this wallet');
    }
    const key = registered ?? publicKey;
    if (!key) throw new ApprovalError('KeyNotSet', 'No quantum-safe key registered for this wallet yet');
    if (allowance.expiresAt <= this.nowSeconds()) throw new ApprovalError('Expired', 'This approval has expired');
    const nonceKey = `${allowance.wallet}:${allowance.nonce}`;
    if (this.usedNonces.has(nonceKey)) throw new ApprovalError('NonceUsed', 'This approval was already used');
    if (!verifyAllowance(allowance, signature, key)) throw new ApprovalError('BadSignature', 'The quantum-safe signature does not match');
    if (!policyWithinAllowance(policy, allowance)) {
      throw new ApprovalError('PolicyMismatch', 'The wallet policy would allow more than you approved');
    }

    if (!registered) this.keys.set(allowance.wallet, key);
    this.usedNonces.add(nonceKey);
    const hash = policyHash(policy);
    this.policies.set(hash, { policy, spent: 0n });
    return { policyHash: hash };
  }

  async transfer(request: TransferRequest): Promise<TransferResult> {
    const granted = this.policies.get(request.policyHash);
    const refuse = (refused: string): TransferResult => ({ txHash: '', refused });
    if (!granted) return refuse('UnknownPolicy');
    const { policy } = granted;
    const now = this.nowSeconds();
    if (now < policy.validAfter || now >= policy.validUntil) return refuse('PolicyNotActive');
    if (!policy.allowedRecipients.includes(request.recipient)) return refuse('RecipientNotAllowed');
    const limit = policy.assets.find((a) => a.asset === request.asset);
    if (!limit) return refuse('AssetNotAllowed');
    if (request.amount <= 0n || request.amount > limit.perTransaction) return refuse('AmountOverLimit');
    if (limit.total !== null && granted.spent + request.amount > limit.total) return refuse('TotalOverLimit');
    if (this.ledger.balance(request.asset, request.from) < request.amount) return refuse('InsufficientBalance');

    granted.spent += request.amount;
    const deposit = this.ledger.record(request.asset, request.recipient, request.amount, request.from);
    return { txHash: deposit.txHash };
  }
}
