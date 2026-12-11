/**
 * TEST MONEY ONLY. A stand-in for the Stellar ledger, so the sandbox wallet and the sandbox provider
 * can see the same "deposits" when no network is available. Nothing here touches a real chain.
 */
export interface SandboxDeposit {
  txHash: string;
  asset: string;
  recipient: string;
  /** Stroops. */
  amount: bigint;
  at: Date;
}

export interface SandboxLedgerSnapshot {
  deposits: SandboxDeposit[];
  counter: number;
}

export class SandboxLedger {
  private readonly deposits: SandboxDeposit[] = [];
  private counter = 0;

  constructor(private readonly now: () => Date = () => new Date()) {}

  record(asset: string, recipient: string, amount: bigint): SandboxDeposit {
    this.counter += 1;
    const deposit: SandboxDeposit = {
      txHash: `sandbox-${this.counter.toString().padStart(6, '0')}`,
      asset,
      recipient,
      amount,
      at: this.now(),
    };
    this.deposits.push(deposit);
    return deposit;
  }

  depositsTo(recipient: string): SandboxDeposit[] {
    return this.deposits.filter((d) => d.recipient === recipient);
  }

  snapshot(): SandboxLedgerSnapshot {
    return { deposits: [...this.deposits], counter: this.counter };
  }

  restore(snapshot: SandboxLedgerSnapshot): void {
    this.deposits.splice(0, this.deposits.length, ...snapshot.deposits);
    this.counter = snapshot.counter;
  }
}
