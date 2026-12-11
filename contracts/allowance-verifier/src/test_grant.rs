//! `approve_and_grant`: the one-tap path, against a stand-in for the Sumback wallet whose owner-only
//! entry points call `owner.require_auth()` exactly as Sumback's do.

extern crate std;

use soroban_sdk::{
    contract, contractimpl, contracttype,
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke},
    vec,
    xdr::ToXdr,
    Address, BytesN, Env, IntoVal, Symbol, Vec,
};

use crate::{
    fixture,
    sumback::{ActionKind, AssetLimit, CheckKind, Policy, PolicyState, ServicePermission},
    Allowance, AllowanceVerifier, AllowanceVerifierClient, Error, ALLOWANCE_VERSION,
};

const NOW: u64 = 1_700_000_000;

#[contracttype]
#[derive(Clone)]
enum MockKey {
    Owner,
    Granted,
    Revoked,
}

/// Stand-in for the Sumback wallet: owner-only `approve_policy` and `revoke_policy`.
#[contract]
pub struct MockSumbackWallet;

#[contractimpl]
impl MockSumbackWallet {
    pub fn __constructor(env: Env, owner: Address) {
        env.storage().instance().set(&MockKey::Owner, &owner);
    }

    pub fn approve_policy(env: Env, policy: Policy) -> BytesN<32> {
        let owner: Address = env.storage().instance().get(&MockKey::Owner).unwrap();
        owner.require_auth();
        let granted: u32 = env.storage().instance().get(&MockKey::Granted).unwrap_or(0);
        env.storage().instance().set(&MockKey::Granted, &(granted + 1));
        env.crypto().sha256(&policy.to_xdr(&env)).into()
    }

    pub fn revoke_policy(env: Env, policy_hash: BytesN<32>) -> PolicyState {
        let owner: Address = env.storage().instance().get(&MockKey::Owner).unwrap();
        owner.require_auth();
        let revoked: u32 = env.storage().instance().get(&MockKey::Revoked).unwrap_or(0);
        env.storage().instance().set(&MockKey::Revoked, &(revoked + 1));
        PolicyState {
            policy_hash,
            revoked: true,
            next_sequence: 1,
            utc_day: 0,
            daily_spend: Vec::new(&env),
            total_spend: Vec::new(&env),
        }
    }

    pub fn counts(env: Env) -> (u32, u32) {
        (
            env.storage().instance().get(&MockKey::Granted).unwrap_or(0),
            env.storage().instance().get(&MockKey::Revoked).unwrap_or(0),
        )
    }
}

struct Setup {
    env: Env,
    verifier: AllowanceVerifierClient<'static>,
    wallet: MockSumbackWalletClient<'static>,
    owner: Address,
}

fn setup() -> Setup {
    let env = Env::default();
    env.ledger().set_timestamp(NOW);
    let owner = Address::generate(&env);
    // The fixture allowance names this wallet address, so the stand-in is registered there.
    let wallet_id = env.register_at(&Address::from_str(&env, fixture::WALLET), MockSumbackWallet, (owner.clone(),));
    let verifier_id = env.register(AllowanceVerifier, ());
    Setup {
        verifier: AllowanceVerifierClient::new(&env, &verifier_id),
        wallet: MockSumbackWalletClient::new(&env, &wallet_id),
        owner,
        env,
    }
}

fn allowance(env: &Env) -> Allowance {
    Allowance {
        version: ALLOWANCE_VERSION,
        wallet: Address::from_str(env, fixture::WALLET),
        provider: Address::from_str(env, fixture::PROVIDER),
        asset: Address::from_str(env, fixture::ASSET),
        max_amount: fixture::MAX_AMOUNT,
        min_net_payout: fixture::MIN_NET_PAYOUT,
        payout_currency: Symbol::new(env, fixture::PAYOUT_CURRENCY),
        quote_id: BytesN::from_array(env, &fixture::QUOTE_ID),
        expires_at: fixture::EXPIRES_AT,
        nonce: fixture::NONCE,
    }
}

fn allowance_hash(env: &Env) -> BytesN<32> {
    env.crypto().sha256(&allowance(env).to_xdr(env)).into()
}

fn pq_key(env: &Env) -> BytesN<1952> {
    BytesN::from_array(env, &fixture::PUBLIC_KEY.try_into().unwrap())
}

fn signature(env: &Env) -> BytesN<3309> {
    BytesN::from_array(env, &fixture::SIGNATURE.try_into().unwrap())
}

/// The narrowest policy for this allowance, as BridgeKey builds it.
fn policy(env: &Env) -> Policy {
    let a = allowance(env);
    Policy {
        schema_version: 1,
        policy_id: allowance_hash(env),
        agent_id: 7,
        revision: 1,
        signer: Address::generate(env),
        provider: Address::generate(env),
        required_checks: vec![env, CheckKind::Metadata, CheckKind::SignerAccount],
        max_assessment_age: 30 * 86_400,
        max_risk_score: 30,
        assets: vec![
            env,
            AssetLimit {
                asset: a.asset.clone(),
                per_transaction: a.max_amount,
                per_day: a.max_amount,
                total: Some(a.max_amount),
            },
        ],
        allowed_recipients: vec![env, a.provider.clone()],
        blocked_recipients: Vec::new(env),
        valid_after: NOW - 60,
        valid_until: a.expires_at,
        action_kinds: vec![env, ActionKind::Transfer],
        service: ServicePermission::Disabled,
    }
}

#[test]
fn one_owner_signature_covers_key_allowance_and_policy() {
    let s = setup();
    let env = &s.env;
    let policy = policy(env);
    let retire: Vec<BytesN<32>> = Vec::new(env);

    // Exactly one authorization from the owner: approve_and_grant, with Sumback's approve_policy
    // as its sub-invocation. If the wallet's require_auth were not covered, the call would fail.
    env.mock_auths(&[MockAuth {
        address: &s.owner,
        invoke: &MockAuthInvoke {
            contract: &s.verifier.address,
            fn_name: "approve_and_grant",
            args: (
                s.owner.clone(),
                Some(pq_key(env)),
                allowance(env),
                signature(env),
                policy.clone(),
                retire.clone(),
            )
                .into_val(env),
            sub_invokes: &[MockAuthInvoke {
                contract: &s.wallet.address,
                fn_name: "approve_policy",
                args: (policy.clone(),).into_val(env),
                sub_invokes: &[],
            }],
        },
    }]);

    let grant = s.verifier.approve_and_grant(
        &s.owner,
        &Some(pq_key(env)),
        &allowance(env),
        &signature(env),
        &policy,
        &retire,
    );
    // Read the recorded authorizations before any other call replaces them.
    let auths = env.auths();
    assert_eq!(auths.len(), 1, "one signature from one signer");
    assert_eq!(auths[0].0, s.owner);
    assert_eq!(auths[0].1.sub_invocations.len(), 1, "Sumback's approve_policy rides inside it");

    assert_eq!(grant.allowance_hash, allowance_hash(env));
    assert_eq!(s.wallet.counts(), (1, 0));
    assert!(s.verifier.is_active(&grant.allowance_hash));
    assert_eq!(s.verifier.pq_key(&s.owner), Some(pq_key(env)));
}

#[test]
fn retires_finished_policies_in_the_same_signature() {
    let s = setup();
    let env = &s.env;
    let policy = policy(env);
    let old_a = BytesN::from_array(env, &[1u8; 32]);
    let old_b = BytesN::from_array(env, &[2u8; 32]);
    let retire = vec![env, old_a.clone(), old_b.clone()];

    env.mock_auths(&[MockAuth {
        address: &s.owner,
        invoke: &MockAuthInvoke {
            contract: &s.verifier.address,
            fn_name: "approve_and_grant",
            args: (s.owner.clone(), Some(pq_key(env)), allowance(env), signature(env), policy.clone(), retire.clone())
                .into_val(env),
            sub_invokes: &[
                MockAuthInvoke { contract: &s.wallet.address, fn_name: "revoke_policy", args: (old_a,).into_val(env), sub_invokes: &[] },
                MockAuthInvoke { contract: &s.wallet.address, fn_name: "revoke_policy", args: (old_b,).into_val(env), sub_invokes: &[] },
                MockAuthInvoke { contract: &s.wallet.address, fn_name: "approve_policy", args: (policy.clone(),).into_val(env), sub_invokes: &[] },
            ],
        },
    }]);

    s.verifier
        .approve_and_grant(&s.owner, &Some(pq_key(env)), &allowance(env), &signature(env), &policy, &retire);
    assert_eq!(s.wallet.counts(), (1, 2));
}

#[test]
fn refuses_a_policy_that_pays_someone_else() {
    let s = setup();
    let env = &s.env;
    env.mock_all_auths();
    let mut p = policy(env);
    p.allowed_recipients = vec![env, Address::generate(env)];
    let result = s.verifier.try_approve_and_grant(
        &s.owner, &Some(pq_key(env)), &allowance(env), &signature(env), &p, &Vec::new(env),
    );
    assert_eq!(result, Err(Ok(Error::PolicyMismatch)));
    assert_eq!(s.wallet.counts(), (0, 0));
}

#[test]
fn refuses_a_policy_that_allows_more_than_the_signed_maximum() {
    let s = setup();
    let env = &s.env;
    env.mock_all_auths();
    let mut p = policy(env);
    let mut limit = p.assets.get_unchecked(0);
    limit.total = Some(fixture::MAX_AMOUNT + 1);
    p.assets = vec![env, limit];
    let result = s.verifier.try_approve_and_grant(
        &s.owner, &Some(pq_key(env)), &allowance(env), &signature(env), &p, &Vec::new(env),
    );
    assert_eq!(result, Err(Ok(Error::PolicyMismatch)));
}

#[test]
fn refuses_a_policy_that_outlives_the_allowance() {
    let s = setup();
    let env = &s.env;
    env.mock_all_auths();
    let mut p = policy(env);
    p.valid_until = fixture::EXPIRES_AT + 1;
    let result = s.verifier.try_approve_and_grant(
        &s.owner, &Some(pq_key(env)), &allowance(env), &signature(env), &p, &Vec::new(env),
    );
    assert_eq!(result, Err(Ok(Error::PolicyMismatch)));
}

#[test]
fn refuses_a_policy_not_tied_to_this_allowance() {
    let s = setup();
    let env = &s.env;
    env.mock_all_auths();
    let mut p = policy(env);
    p.policy_id = BytesN::from_array(env, &[9u8; 32]);
    let result = s.verifier.try_approve_and_grant(
        &s.owner, &Some(pq_key(env)), &allowance(env), &signature(env), &p, &Vec::new(env),
    );
    assert_eq!(result, Err(Ok(Error::PolicyMismatch)));
}

#[test]
fn refuses_a_different_key_once_one_is_registered() {
    let s = setup();
    let env = &s.env;
    env.mock_all_auths();
    s.verifier.set_pq_key(&s.owner, &pq_key(env));
    let other = BytesN::from_array(env, &[7u8; 1952]);
    let result = s.verifier.try_approve_and_grant(
        &s.owner, &Some(other), &allowance(env), &signature(env), &policy(env), &Vec::new(env),
    );
    assert_eq!(result, Err(Ok(Error::KeyMismatch)));
}

#[test]
fn later_cash_outs_pass_no_key() {
    let s = setup();
    let env = &s.env;
    env.mock_all_auths();
    s.verifier.set_pq_key(&s.owner, &pq_key(env));
    let grant = s
        .verifier
        .approve_and_grant(&s.owner, &None, &allowance(env), &signature(env), &policy(env), &Vec::new(env));
    assert!(s.verifier.is_active(&grant.allowance_hash));
}

/// The policy bytes the TypeScript API builds (`policyToScVal`) decode into the contract's `Policy`,
/// pass `check_policy`, and hash to the same value on both sides.
#[test]
fn accepts_the_policy_exactly_as_the_api_encodes_it() {
    use soroban_sdk::{xdr::FromXdr, Bytes};

    let s = setup();
    let env = &s.env;
    let policy = Policy::from_xdr(env, &Bytes::from_slice(env, fixture::POLICY)).expect("TS policy decodes");
    assert_eq!(policy.policy_id.clone(), allowance_hash(env));
    assert_eq!(policy.signer.clone(), Address::from_str(env, fixture::AGENT_SIGNER));
    assert_eq!(policy.clone().to_xdr(env), Bytes::from_slice(env, fixture::POLICY));

    env.mock_all_auths();
    let grant = s.verifier.approve_and_grant(
        &s.owner,
        &Some(pq_key(env)),
        &allowance(env),
        &signature(env),
        &policy,
        &Vec::new(env),
    );
    let mut expected = [0u8; 32];
    for (i, byte) in expected.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&fixture::POLICY_HASH_HEX[i * 2..i * 2 + 2], 16).unwrap();
    }
    assert_eq!(grant.policy_hash, BytesN::from_array(env, &expected));
}
