import { describe, expect, it } from 'vitest';
import { allowanceHash } from '@bridgekey/pq';
import { scValToNative } from '@stellar/stellar-sdk';
import { fixtureAllowance } from '../../pq/src/fixture.js';
import { fixtureAgent, FIXTURE_NOW } from '../src/fixture.js';
import { buildSumbackPolicy, policyToScVal } from '../src/index.js';

describe('buildSumbackPolicy', () => {
  const policy = buildSumbackPolicy(fixtureAllowance, fixtureAgent, FIXTURE_NOW);

  it('builds the narrowest policy: one asset, one recipient, one amount', () => {
    expect(policy.allowedRecipients).toEqual([fixtureAllowance.provider]);
    expect(policy.assets).toEqual([
      {
        asset: fixtureAllowance.asset,
        perTransaction: fixtureAllowance.maxAmount,
        perDay: fixtureAllowance.maxAmount,
        total: fixtureAllowance.maxAmount,
      },
    ]);
    expect(policy.validUntil).toBe(fixtureAllowance.expiresAt);
    expect(policy.actionKinds).toEqual(['Transfer']);
  });

  it('ties the policy to the signed allowance through its id', () => {
    expect(Buffer.from(policy.policyId).equals(Buffer.from(allowanceHash(fixtureAllowance)))).toBe(true);
  });

  it('refuses an allowance that already expired', () => {
    expect(() => buildSumbackPolicy(fixtureAllowance, fixtureAgent, fixtureAllowance.expiresAt)).toThrow();
  });

  it('encodes enums and options the way Soroban does', () => {
    const native = scValToNative(policyToScVal(policy)) as Record<string, unknown>;
    expect(native.action_kinds).toEqual([['Transfer']]);
    expect(native.service).toEqual(['Disabled']);
    expect((native.assets as Array<Record<string, unknown>>)[0]?.total).toBe(fixtureAllowance.maxAmount);
  });
});
