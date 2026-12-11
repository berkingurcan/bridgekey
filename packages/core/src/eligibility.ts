import { parseAmount, USDC_DECIMALS } from './money.js';
import type { EligibilityRequest, EligibilityResult, ProviderCapabilities } from './types.js';

const NETWORK_NAMES: Record<string, string> = {
  stellar: 'Stellar', ethereum: 'Ethereum', polygon: 'Polygon', solana: 'Solana', base: 'Base', other: 'this network',
};

/**
 * Decides whether one user can use one provider for one payout, and says why not.
 * Deterministic on purpose: the agent explains this result, it never decides it.
 */
export function evaluateEligibility(caps: ProviderCapabilities, request: EligibilityRequest): EligibilityResult {
  const reasons: string[] = [];
  const { user, destination, inputNetwork, inputAmount } = request;

  if (!caps.networks.includes(inputNetwork)) {
    reasons.push(`${caps.displayName} does not accept USDC on ${NETWORK_NAMES[inputNetwork] ?? inputNetwork}.`);
  }

  const coverage = caps.coverage.find((c) => c.country === destination.country);
  if (!coverage) {
    reasons.push(`${caps.displayName} does not pay out in ${destination.country}.`);
  } else {
    if (!coverage.currencies.includes(destination.currency)) {
      reasons.push(`${caps.displayName} does not pay out ${destination.currency} in ${destination.country}.`);
    }
    if (!coverage.methods.includes(destination.method)) {
      reasons.push(`${caps.displayName} does not support ${destination.method} payouts in ${destination.country}.`);
    }
    if (coverage.requiresResidence && user.residenceCountry !== destination.country) {
      reasons.push(`${caps.displayName} requires you to live in ${destination.country}.`);
    }
    if (coverage.blockedCitizenships?.includes(user.citizenship)) {
      reasons.push(`${caps.displayName} does not accept ${user.citizenship} citizens here.`);
    } else if (coverage.acceptedCitizenships && !coverage.acceptedCitizenships.includes(user.citizenship)) {
      reasons.push(`${caps.displayName} does not list ${user.citizenship} citizenship as accepted here.`);
    }
    if (coverage.requiresLocalBankAccount && !user.hasLocalBankAccount) {
      reasons.push(`${caps.displayName} requires a local bank account in ${destination.country}.`);
    }
    if (!user.idTypes.some((id) => coverage.acceptedIdTypes.includes(id))) {
      reasons.push(`${caps.displayName} needs one of these IDs: ${coverage.acceptedIdTypes.join(', ')}.`);
    }
  }

  const amount = parseAmount(inputAmount, USDC_DECIMALS);
  if (caps.minAmountUsdc && amount < parseAmount(caps.minAmountUsdc, USDC_DECIMALS)) {
    reasons.push(`${caps.displayName} needs at least ${caps.minAmountUsdc} USDC.`);
  }
  if (caps.maxAmountUsdc && amount > parseAmount(caps.maxAmountUsdc, USDC_DECIMALS)) {
    reasons.push(`${caps.displayName} accepts at most ${caps.maxAmountUsdc} USDC.`);
  }

  return { providerId: caps.providerId, eligible: reasons.length === 0, reasons };
}
