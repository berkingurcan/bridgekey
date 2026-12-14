/** Thin client for the BridgeKey API. The agent never holds provider keys or the owner's keys. */
export class BridgeKeyApi {
  constructor(private readonly baseUrl: string) {}

  findProviders(request: unknown): Promise<unknown> {
    return this.post('/providers/search', request);
  }

  getQuotes(request: unknown): Promise<unknown> {
    return this.post('/quotes', request);
  }

  /** Creates the provider order and drafts what the owner approves. Moves no money. */
  cashout(quoteRef: string, wallet: string, beneficiary: Record<string, string>, idempotencyKey: string): Promise<unknown> {
    return this.post('/cashout', { quoteRef, wallet, beneficiary, idempotencyKey });
  }

  /** Retries the payment after an approval whose transfer did not go out. */
  retry(payoutId: string): Promise<unknown> {
    return this.post(`/payouts/${payoutId}/execute`, {});
  }

  status(payoutId: string): Promise<unknown> {
    return this.get(`/payouts/${payoutId}`);
  }

  log(label: string, detail?: string, tone?: 'ok' | 'warn' | 'err'): Promise<unknown> {
    return this.post('/events', { source: 'agent', label, detail, tone }).catch(() => undefined);
  }

  private async get(path: string): Promise<unknown> {
    return this.handle(await fetch(`${this.baseUrl}${path}`));
  }

  private async post(path: string, body: unknown): Promise<unknown> {
    return this.handle(
      await fetch(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    );
  }

  private async handle(response: Response): Promise<unknown> {
    const body = (await response.json()) as unknown;
    if (!response.ok) {
      const message = typeof body === 'object' && body && 'error' in body ? String(body.error) : response.statusText;
      throw new Error(`${response.status}: ${message}`);
    }
    return body;
  }
}
