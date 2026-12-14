/**
 * TEST MONEY ONLY. A stand-in for the Stellar ledger, so the sandbox wallet and the sandbox provider
 * can see the same "deposits" when no network is available. Nothing here touches a real chain.
 */
export interface SandboxDeposit {
  txHash: string;
  asset: string;
  from?: string;
  recipient: string;
  /** Stroops. */
  amount: bigint;
  at: Date;
}

export interface SandboxLedgerSnapshot {
  deposits: SandboxDeposit[];
  balances: Array<[string, bigint]>;
  counter: number;
}

export class SandboxLedger {
  private readonly deposits: SandboxDeposit[] = [];
  private readonly balances = new Map<string, bigint>();
  private counter = 0;

  constructor(private readonly now: () => Date = () => new Date()) {}

  /** Gives test money to a wallet (faucet). */
  mint(asset: string, recipient: string, amount: bigint): SandboxDeposit {
    const key = `${asset}:${recipient}`;
    this.balances.set(key, (this.balances.get(key) ?? 0n) + amount);
    this.counter += 1;
    const deposit: SandboxDeposit = { txHash: `sandbox-${this.counter.toString().padStart(6, '0')}`, asset, recipient, amount, at: this.now() };
    this.deposits.push(deposit);
    return deposit;
  }

  balance(asset: string, owner: string): bigint {
    return this.balances.get(`${asset}:${owner}`) ?? 0n;
  }

  record(asset: string, recipient: string, amount: bigint, from?: string): SandboxDeposit {
    if (from) {
      const fromKey = `${asset}:${from}`;
      const have = this.balances.get(fromKey) ?? 0n;
      if (have < amount) throw new Error('Insufficient test balance');
      this.balances.set(fromKey, have - amount);
      const toKey = `${asset}:${recipient}`;
      this.balances.set(toKey, (this.balances.get(toKey) ?? 0n) + amount);
    }
    this.counter += 1;
    const deposit: SandboxDeposit = { txHash: `sandbox-${this.counter.toString().padStart(6, '0')}`, asset, ...(from ? { from } : {}), recipient, amount, at: this.now() };
    this.deposits.push(deposit);
    return deposit;
  }

  depositsTo(recipient: string): SandboxDeposit[] {
    return this.deposits.filter((d) => d.recipient === recipient);
  }

  snapshot(): SandboxLedgerSnapshot {
    return { deposits: [...this.deposits], balances: [...this.balances], counter: this.counter };
  }

  restore(snapshot: SandboxLedgerSnapshot): void {
    this.deposits.splice(0, this.deposits.length, ...snapshot.deposits);
    this.balances.clear();
    for (const [k, v] of snapshot.balances ?? []) this.balances.set(k, v);
    this.counter = snapshot.counter;
  }
}
