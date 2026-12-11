import type { ApprovalProof, TransferRequest, TransferResult, WalletGateway } from './gateway.js';
import { ApprovalError } from './gateway.js';
import type { ServiceAgent } from './policy.js';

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
 * The owner's passkey submits `approve_and_grant` from the browser; this adapter only confirms the
 * result and pays as the service agent.
 *
 * TODO (run where Testnet is reachable):
 * - confirmApproval: read the tx by `txHash`, check the allowance-verifier's `is_active(allowance hash)`
 *   and take the policy hash from the `PolicyGranted` event.
 * - transfer: call the wallet's `execute` as the agent through stellar-agent-auth's SDK. Its packages
 *   are private (not on npm): add the repo as a git submodule under vendor/ and to the workspace.
 */
export class SumbackWallet implements WalletGateway {
  readonly mode: 'testnet' | 'mainnet';

  constructor(private readonly config: SumbackConfig) {
    this.mode = config.network;
  }

  async confirmApproval(_proof: ApprovalProof): Promise<{ policyHash: string }> {
    throw new ApprovalError('NotConfirmed', `SumbackWallet.confirmApproval is not wired yet (${this.config.network})`);
  }

  async transfer(_request: TransferRequest): Promise<TransferResult> {
    throw new Error('SumbackWallet.transfer: wire to stellar-agent-auth `execute`');
  }
}
