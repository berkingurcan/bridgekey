import type { EligibilityRequest, EligibilityResult, OffRampProvider, ProviderCapabilities } from '@bridgekey/core';

export interface ProviderSearchResult {
  eligible: ProviderCapabilities[];
  ineligible: EligibilityResult[];
}

export class ProviderRegistry {
  private readonly providers = new Map<string, OffRampProvider>();

  register(provider: OffRampProvider): this {
    if (this.providers.has(provider.id)) throw new Error(`Provider ${provider.id} is already registered`);
    this.providers.set(provider.id, provider);
    return this;
  }

  get(id: string): OffRampProvider {
    const provider = this.providers.get(id);
    if (!provider) throw new Error(`Unknown provider: ${id}`);
    return provider;
  }

  all(): OffRampProvider[] {
    return [...this.providers.values()];
  }

  /**
   * Splits every registered provider into eligible and ineligible for this request.
   * A provider that cannot be reached counts as ineligible, with the error as its reason.
   */
  async search(request: EligibilityRequest): Promise<ProviderSearchResult> {
    const results = await Promise.all(
      this.all().map(async (provider) => {
        try {
          return { caps: await provider.getCapabilities(), result: await provider.checkEligibility(request) };
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          return { caps: undefined, result: { providerId: provider.id, eligible: false, reasons: [`Unavailable: ${message}`] } };
        }
      }),
    );
    return {
      eligible: results.flatMap((r) => (r.result.eligible && r.caps ? [r.caps] : [])),
      ineligible: results.filter((r) => !r.result.eligible).map((r) => r.result),
    };
  }
}
