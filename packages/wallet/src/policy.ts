import { sha256 } from '@noble/hashes/sha2.js';
import { allowanceHash, type Allowance } from '@bridgekey/pq';
import { Address, nativeToScVal, xdr } from '@stellar/stellar-sdk';

export type CheckKind = 'Code' | 'Endpoint' | 'Media' | 'Metadata' | 'SignerAccount' | 'SignerHistory' | 'ThreatFeed' | 'Token';

/** BridgeKey's service agent, registered and verified in Sumback once. Every per-payout policy names it. */
export interface ServiceAgent {
  agentId: bigint;
  revision: bigint;
  /** The agent's signing account, G... */
  signer: string;
  /** Sumback verification provider the policy trusts, C... or G... */
  verificationProvider: string;
  requiredChecks: CheckKind[];
  /** Seconds. */
  maxAssessmentAge: bigint;
  maxRiskScore: number;
}

/**
 * Sumback `Policy` (stellar-agent-auth, contracts/shared-types/src/policy.rs), as BridgeKey fills it
 * for one cash-out. The allowance-verifier contract refuses a policy that allows more than this.
 */
export interface SumbackPolicy {
  schemaVersion: number;
  /** = the allowance hash, which ties the policy to the signed allowance. */
  policyId: Uint8Array;
  agentId: bigint;
  revision: bigint;
  signer: string;
  provider: string;
  requiredChecks: CheckKind[];
  maxAssessmentAge: bigint;
  maxRiskScore: number;
  assets: Array<{ asset: string; perTransaction: bigint; perDay: bigint; total: bigint | null }>;
  allowedRecipients: string[];
  blockedRecipients: string[];
  validAfter: bigint;
  validUntil: bigint;
  actionKinds: Array<'Transfer'>;
  service: 'Disabled';
}

/** The narrowest policy for one cash-out: one asset, one recipient, one amount, valid until the allowance expires. */
export function buildSumbackPolicy(allowance: Allowance, agent: ServiceAgent, now: bigint): SumbackPolicy {
  if (allowance.expiresAt <= now) throw new RangeError('Allowance has already expired');
  return {
    schemaVersion: 1,
    policyId: allowanceHash(allowance),
    agentId: agent.agentId,
    revision: agent.revision,
    signer: agent.signer,
    provider: agent.verificationProvider,
    requiredChecks: agent.requiredChecks,
    maxAssessmentAge: agent.maxAssessmentAge,
    maxRiskScore: agent.maxRiskScore,
    assets: [{ asset: allowance.asset, perTransaction: allowance.maxAmount, perDay: allowance.maxAmount, total: allowance.maxAmount }],
    allowedRecipients: [allowance.provider],
    blockedRecipients: [],
    validAfter: now,
    validUntil: allowance.expiresAt,
    actionKinds: ['Transfer'],
    service: 'Disabled',
  };
}

/**
 * The same test the allowance-verifier contract runs in `approve_and_grant` (`check_policy`):
 * the policy may not let the agent do more than the signed allowance. True when it is within.
 */
export function policyWithinAllowance(policy: SumbackPolicy, allowance: Allowance): boolean {
  const hash = allowanceHash(allowance);
  const sameId = policy.policyId.length === hash.length && policy.policyId.every((b, i) => b === hash[i]);
  const limit = policy.assets.length === 1 ? policy.assets[0] : undefined;
  const assetWithin =
    limit !== undefined &&
    limit.asset === allowance.asset &&
    limit.perTransaction <= allowance.maxAmount &&
    limit.perDay <= allowance.maxAmount &&
    limit.total !== null &&
    limit.total <= allowance.maxAmount;
  return (
    policy.schemaVersion === 1 &&
    sameId &&
    policy.allowedRecipients.length === 1 &&
    policy.allowedRecipients[0] === allowance.provider &&
    policy.actionKinds.length === 1 &&
    policy.actionKinds[0] === 'Transfer' &&
    policy.service === 'Disabled' &&
    assetWithin &&
    policy.validUntil <= allowance.expiresAt
  );
}

/** Sumback refers to an approved policy by a 32-byte hash. BridgeKey uses sha256 of the policy's XDR. */
export function policyHash(policy: SumbackPolicy): string {
  return Buffer.from(sha256(policyToScVal(policy).toXDR())).toString('hex');
}

const unitEnum = (variant: string) => xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(variant)]);
const addr = (a: string) => new Address(a).toScVal();
const struct = (fields: Array<[string, xdr.ScVal]>) =>
  xdr.ScVal.scvMap(
    [...fields]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, val]) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val })),
  );

/** Encodes the policy as Soroban would: a struct is a map keyed by field name, sorted; a unit enum is `[Symbol]`. */
export function policyToScVal(p: SumbackPolicy): xdr.ScVal {
  return struct([
    ['schema_version', nativeToScVal(p.schemaVersion, { type: 'u32' })],
    ['policy_id', xdr.ScVal.scvBytes(Buffer.from(p.policyId))],
    ['agent_id', nativeToScVal(p.agentId, { type: 'u64' })],
    ['revision', nativeToScVal(p.revision, { type: 'u64' })],
    ['signer', addr(p.signer)],
    ['provider', addr(p.provider)],
    ['required_checks', xdr.ScVal.scvVec(p.requiredChecks.map(unitEnum))],
    ['max_assessment_age', nativeToScVal(p.maxAssessmentAge, { type: 'u64' })],
    ['max_risk_score', nativeToScVal(p.maxRiskScore, { type: 'u32' })],
    [
      'assets',
      xdr.ScVal.scvVec(
        p.assets.map((limit) =>
          struct([
            ['asset', addr(limit.asset)],
            ['per_transaction', nativeToScVal(limit.perTransaction, { type: 'i128' })],
            ['per_day', nativeToScVal(limit.perDay, { type: 'i128' })],
            ['total', limit.total === null ? xdr.ScVal.scvVoid() : nativeToScVal(limit.total, { type: 'i128' })],
          ]),
        ),
      ),
    ],
    ['allowed_recipients', xdr.ScVal.scvVec(p.allowedRecipients.map(addr))],
    ['blocked_recipients', xdr.ScVal.scvVec(p.blockedRecipients.map(addr))],
    ['valid_after', nativeToScVal(p.validAfter, { type: 'u64' })],
    ['valid_until', nativeToScVal(p.validUntil, { type: 'u64' })],
    ['action_kinds', xdr.ScVal.scvVec(p.actionKinds.map(unitEnum))],
    ['service', unitEnum(p.service)],
  ]);
}
