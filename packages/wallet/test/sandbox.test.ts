import { describe, expect, it } from 'vitest';
import { SandboxLedger } from '@bridgekey/core';
import { generateKeyPair, signAllowance } from '@bridgekey/pq';
import { StrKey } from '@stellar/stellar-sdk';
import { fixtureAllowance } from '../../pq/src/fixture.js';
import { fixtureAgent } from '../src/fixture.js';
import { ApprovalError, buildSumbackPolicy, SandboxWallet } from '../src/index.js';

const NOW = new Date(1_700_000_000_000);
const NOW_S = 1_700_000_000n;
const owner = generateKeyPair(new Uint8Array(32).fill(7));

function setup() {
  const ledger = new SandboxLedger(() => NOW);
  const wallet = new SandboxWallet(ledger, () => NOW);
  const policy = buildSumbackPolicy(fixtureAllowance, fixtureAgent, NOW_S);
  const signature = signAllowance(fixtureAllowance, owner.secretKey);
  return { ledger, wallet, policy, signature };
}

async function code(promise: Promise<unknown>) {
  try {
    await promise;
    return 'ok';
  } catch (error) {
    return error instanceof ApprovalError ? error.code : String(error);
  }
}

describe('SandboxWallet approvals', () => {
  it('accepts a real ML-DSA signature and registers the key the first time', async () => {
    const { wallet, policy, signature } = setup();
    const { policyHash } = await wallet.confirmApproval({ allowance: fixtureAllowance, policy, signature, publicKey: owner.publicKey });
    expect(policyHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('refuses a forged signature, a reused nonce, a different key and a wider policy', async () => {
    const { wallet, policy, signature } = setup();
    const forged = signature.slice();
    forged[0] = forged[0]! ^ 1;
    expect(await code(wallet.confirmApproval({ allowance: fixtureAllowance, policy, signature: forged, publicKey: owner.publicKey }))).toBe('BadSignature');
    expect(await code(wallet.confirmApproval({ allowance: fixtureAllowance, policy, signature }))).toBe('KeyNotSet');

    const wider = { ...policy, allowedRecipients: [StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 9))] };
    expect(await code(wallet.confirmApproval({ allowance: fixtureAllowance, policy: wider, signature, publicKey: owner.publicKey }))).toBe('PolicyMismatch');

    await wallet.confirmApproval({ allowance: fixtureAllowance, policy, signature, publicKey: owner.publicKey });
    expect(await code(wallet.confirmApproval({ allowance: fixtureAllowance, policy, signature }))).toBe('NonceUsed');

    const other = generateKeyPair(new Uint8Array(32).fill(8));
    const next = { ...fixtureAllowance, nonce: 2n };
    const nextPolicy = buildSumbackPolicy(next, fixtureAgent, NOW_S);
    expect(
      await code(wallet.confirmApproval({ allowance: next, policy: nextPolicy, signature: signAllowance(next, other.secretKey), publicKey: other.publicKey })),
    ).toBe('KeyMismatch');
    // Later cash-outs pass no key: the registered one is used.
    expect(await code(wallet.confirmApproval({ allowance: next, policy: nextPolicy, signature: signAllowance(next, owner.secretKey) }))).toBe('ok');
  });
});

describe('SandboxWallet payments', () => {
  it('pays the approved provider once, and nothing more', async () => {
    const { wallet, ledger, policy, signature } = setup();
    const from = fixtureAllowance.wallet;
    wallet.ensureFunded(fixtureAllowance.asset, from, fixtureAllowance.maxAmount);
    const { policyHash } = await wallet.confirmApproval({ allowance: fixtureAllowance, policy, signature, publicKey: owner.publicKey });
    const pay = (recipient: string, amount: bigint) =>
      wallet.transfer({ policyHash, from, asset: fixtureAllowance.asset, recipient, amount });

    expect((await pay(StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 9)), 1n)).refused).toBe('RecipientNotAllowed');
    expect((await pay(fixtureAllowance.provider, fixtureAllowance.maxAmount + 1n)).refused).toBe('AmountOverLimit');

    const paid = await pay(fixtureAllowance.provider, fixtureAllowance.maxAmount);
    expect(paid.refused).toBeUndefined();
    expect(ledger.depositsTo(fixtureAllowance.provider)).toHaveLength(1);
    expect((await pay(fixtureAllowance.provider, 1n)).refused).toBe('TotalOverLimit');
  });
});
