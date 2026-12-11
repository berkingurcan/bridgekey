extern crate std;

use soroban_sdk::{
    testutils::{Address as _, Ledger},
    xdr::ToXdr,
    Address, Bytes, BytesN, Env, Symbol,
};

use crate::{fixture, Allowance, AllowanceVerifier, AllowanceVerifierClient, Error, ALLOWANCE_VERSION};

fn fixture_allowance(env: &Env) -> Allowance {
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

fn public_key(env: &Env) -> BytesN<1952> {
    BytesN::from_array(env, &fixture::PUBLIC_KEY.try_into().unwrap())
}

fn signature(env: &Env) -> BytesN<3309> {
    BytesN::from_array(env, &fixture::SIGNATURE.try_into().unwrap())
}

fn setup() -> (Env, AllowanceVerifierClient<'static>, Address) {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_700_000_000);
    let id = env.register(AllowanceVerifier, ());
    let client = AllowanceVerifierClient::new(&env, &id);
    let owner = Address::generate(&env);
    (env, client, owner)
}

#[test]
fn rust_xdr_matches_the_typescript_message() {
    let env = Env::default();
    let message = fixture_allowance(&env).to_xdr(&env);
    assert_eq!(message, Bytes::from_slice(&env, fixture::MESSAGE));
}

#[test]
fn approves_with_a_valid_ml_dsa_signature() {
    let (env, client, owner) = setup();
    client.set_pq_key(&owner, &public_key(&env));

    let hash = client.approve(&owner, &fixture_allowance(&env), &signature(&env));

    let mut expected = [0u8; 32];
    for (i, byte) in expected.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&fixture::ALLOWANCE_HASH_HEX[i * 2..i * 2 + 2], 16).unwrap();
    }
    assert_eq!(hash, BytesN::from_array(&env, &expected));
    assert!(client.is_active(&hash));
    assert_eq!(client.allowance(&hash).unwrap().owner, owner);
}

#[test]
#[should_panic]
fn rejects_a_tampered_allowance() {
    let (env, client, owner) = setup();
    client.set_pq_key(&owner, &public_key(&env));
    let mut allowance = fixture_allowance(&env);
    allowance.max_amount += 1;
    client.approve(&owner, &allowance, &signature(&env));
}

#[test]
fn rejects_a_reused_nonce() {
    let (env, client, owner) = setup();
    client.set_pq_key(&owner, &public_key(&env));
    client.approve(&owner, &fixture_allowance(&env), &signature(&env));
    let again = client.try_approve(&owner, &fixture_allowance(&env), &signature(&env));
    assert_eq!(again, Err(Ok(Error::NonceUsed)));
}

#[test]
fn rejects_an_expired_allowance() {
    let (env, client, owner) = setup();
    client.set_pq_key(&owner, &public_key(&env));
    env.ledger().set_timestamp(fixture::EXPIRES_AT);
    let result = client.try_approve(&owner, &fixture_allowance(&env), &signature(&env));
    assert_eq!(result, Err(Ok(Error::Expired)));
}

#[test]
fn rejects_when_no_key_is_registered() {
    let (env, client, owner) = setup();
    let result = client.try_approve(&owner, &fixture_allowance(&env), &signature(&env));
    assert_eq!(result, Err(Ok(Error::KeyNotSet)));
}

#[test]
fn allowance_stops_being_active_after_expiry() {
    let (env, client, owner) = setup();
    client.set_pq_key(&owner, &public_key(&env));
    let hash = client.approve(&owner, &fixture_allowance(&env), &signature(&env));
    env.ledger().set_timestamp(fixture::EXPIRES_AT + 1);
    assert!(!client.is_active(&hash));
}
