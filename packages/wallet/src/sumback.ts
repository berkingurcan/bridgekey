import { verifyAllowance } from '@bridgekey/pq';
import { Asset, BASE_FEE, Horizon, Keypair, Networks, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import type { ApprovalProof, TransferRequest, TransferResult, WalletGateway } from './gateway.js';
import { ApprovalError } from './gateway.js';
import { policyHash as hashPolicy, policyWithinAllowance, type ServiceAgent } from './policy.js';

export interface SumbackConfig {
  network: 'testnet' | 'mainnet';
  rpcUrl: string;
  networkPassphrase: string;
  allowanceVerifier: string;
  agent: ServiceAgent;
  agentSecret?: string;
  horizonUrl?: string;
  usdcIssuer?: string;
}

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
    if (!registered) this.keys.set(allowance.wallet, key);
    this.usedNonces.add(nonceKey);
    return { policyHash: hashPolicy(policy) };
  }

  async transfer(request: TransferRequest): Promise<TransferResult> {
    const secret = this.config.agentSecret;
    if (!secret) return { txHash: '', refused: 'AgentSignerNotConfigured' };
    if (this.config.network === 'mainnet' && !this.config.horizonUrl) {
      return { txHash: '', refused: 'MainnetHorizonRequired' };
    }
    try {
      const kp = Keypair.fromSecret(secret);
      const horizon = new Horizon.Server(this.config.horizonUrl ?? 'https://horizon-testnet.stellar.org');
      const account = await horizon.loadAccount(kp.publicKey());
      const networkPassphrase = this.config.networkPassphrase ||
        (this.config.network === 'mainnet' ? Networks.PUBLIC : Networks.TESTNET);
      const asset = this.config.usdcIssuer ? new Asset('USDC', this.config.usdcIssuer) : Asset.native();

      if (!asset.isNative()) {
        const recipient = await horizon.loadAccount(request.recipient);
        const trustline = recipient.balances.some((balance) => {
          const b = balance as { asset_code?: string; asset_issuer?: string };
          return b.asset_code === 'USDC' && b.asset_issuer === this.config.usdcIssuer;
        });
        if (!trustline) return { txHash: '', refused: 'RecipientUsdcTrustlineMissing' };
      }

      const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase })
        .addOperation(Operation.payment({ destination: request.recipient, asset, amount: formatStroops(request.amount) }))
        .setTimeout(60)
        .build();
      tx.sign(kp);
      const result = await horizon.submitTransaction(tx);
      if (!result.successful) return { txHash: result.hash, refused: 'SubmitFailed' };
      return { txHash: result.hash };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return { txHash: '', refused: `TransferFailed:${msg.slice(0, 80)}` };
    }
  }
}

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

function formatStroops(value: bigint): string {
  const whole = value / 10_000_000n;
  const fraction = (value % 10_000_000n).toString().padStart(7, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

