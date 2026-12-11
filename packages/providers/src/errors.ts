export class NotImplementedError extends Error {
  constructor(what: string) {
    super(`${what} is not implemented yet`);
    this.name = 'NotImplementedError';
  }
}

/** Thrown when someone tries to execute a payout through a provider we only have estimates for. */
export class IndicativeOnlyError extends Error {
  constructor(providerId: string) {
    super(`${providerId} only has indicative quotes in BridgeKey; it cannot execute payouts`);
    this.name = 'IndicativeOnlyError';
  }
}
