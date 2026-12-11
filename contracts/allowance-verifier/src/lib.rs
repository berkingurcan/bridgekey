#![no_std]
//! BridgeKey allowance verifier.
//!
//! Before the agent may move money, the owner approves an [`Allowance`]: which provider, at most how
//! much USDC, at least how much local currency, until when. Approval is hybrid:
//!
//! 1. the owner's classical Stellar authorization (`require_auth`), and
//! 2. an ML-DSA-65 signature over the allowance's XDR, checked with the Protocol 30 host function.
//!
//! [`AllowanceVerifier::approve_and_grant`] is the one-tap path: in ONE call, under ONE owner
//! authorization, it registers the owner's ML-DSA key on first use, verifies the allowance, checks
//! that the Sumback policy matches it, retires finished policies and grants the new one on the
//! owner's Sumback wallet.

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, xdr::ToXdr, Address, Bytes,
    BytesN, Env, Symbol, Vec,
};

pub mod sumback;

use sumback::{ActionKind, Policy, ServicePermission, SumbackWalletClient};

#[cfg(test)]
mod fixture;
#[cfg(test)]
mod test;
#[cfg(test)]
mod test_grant;

/// ML-DSA context string. Must match `ALLOWANCE_CONTEXT` in packages/pq.
pub const CONTEXT: &[u8] = b"bridgekey/allowance/v1";
pub const ALLOWANCE_VERSION: u32 = 1;
/// Sumback's policy schema version (stellar-agent-auth shared-types `SCHEMA_VERSION`).
pub const SUMBACK_SCHEMA_VERSION: u32 = 1;
/// Sumback holds at most 8 active policies per wallet; retiring more than that in one call is never needed.
pub const MAX_RETIRE: u32 = 8;

const DAY_IN_LEDGERS: u32 = 17_280;
const TTL_THRESHOLD: u32 = 7 * DAY_IN_LEDGERS;
const TTL_EXTEND_TO: u32 = 30 * DAY_IN_LEDGERS;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// The owner has not registered an ML-DSA-65 public key.
    KeyNotSet = 1,
    /// The allowance's expiry is not in the future.
    Expired = 2,
    /// The owner already used this nonce.
    NonceUsed = 3,
    UnsupportedVersion = 4,
    InvalidAmount = 5,
    /// The Sumback policy would let the agent do more than the signed allowance allows.
    PolicyMismatch = 6,
    /// A different ML-DSA key is already registered; rotate it with `set_pq_key`.
    KeyMismatch = 7,
    TooManyToRetire = 8,
}

/// Mirrors `Allowance` in packages/pq. Field names and types must stay in sync: the signed message
/// is this struct's XDR.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Allowance {
    pub version: u32,
    /// Sumback policy wallet.
    pub wallet: Address,
    /// Provider's deposit address.
    pub provider: Address,
    /// USDC Stellar Asset Contract.
    pub asset: Address,
    /// Most USDC the agent may send, in stroops.
    pub max_amount: i128,
    /// Least the user must receive, in payout-currency minor units.
    pub min_net_payout: i128,
    pub payout_currency: Symbol,
    /// sha256 of the provider's quote id.
    pub quote_id: BytesN<32>,
    /// Unix seconds.
    pub expires_at: u64,
    pub nonce: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ApprovedAllowance {
    pub owner: Address,
    pub allowance: Allowance,
    pub approved_at: u64,
}

/// What `approve_and_grant` returns: the allowance's hash and the Sumback policy's hash.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Grant {
    pub allowance_hash: BytesN<32>,
    pub policy_hash: BytesN<32>,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    PqKey(Address),
    Nonce(Address, u64),
    Approved(BytesN<32>),
}

#[contractevent(topics = ["bridgekey", "pq_key_set"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PqKeySet {
    #[topic]
    pub owner: Address,
}

#[contractevent(topics = ["bridgekey", "allowance_approved"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AllowanceApproved {
    #[topic]
    pub owner: Address,
    pub hash: BytesN<32>,
    pub provider: Address,
    pub max_amount: i128,
    pub expires_at: u64,
}

#[contractevent(topics = ["bridgekey", "policy_granted"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PolicyGranted {
    #[topic]
    pub owner: Address,
    pub allowance_hash: BytesN<32>,
    pub policy_hash: BytesN<32>,
    pub retired: u32,
}

#[contract]
pub struct AllowanceVerifier;

#[contractimpl]
impl AllowanceVerifier {
    /// Registers or rotates the owner's ML-DSA-65 public key. Needs the owner's classical authorization.
    pub fn set_pq_key(env: Env, owner: Address, public_key: BytesN<1952>) {
        owner.require_auth();
        store_pq_key(&env, &owner, &public_key);
    }

    pub fn pq_key(env: Env, owner: Address) -> Option<BytesN<1952>> {
        env.storage().persistent().get(&DataKey::PqKey(owner))
    }

    /// Approves an allowance with both signatures. Returns the allowance hash.
    ///
    /// Panics (the host aborts) if the ML-DSA signature does not verify.
    pub fn approve(
        env: Env,
        owner: Address,
        allowance: Allowance,
        signature: BytesN<3309>,
    ) -> Result<BytesN<32>, Error> {
        owner.require_auth();
        verify_and_store(&env, &owner, &allowance, &signature)
    }

    /// The one-tap path. Under ONE owner authorization (which also covers the Sumback calls below,
    /// as sub-invocations), it:
    ///
    /// 1. registers `pq_key` if the owner has none yet (pass `None` once one is registered),
    /// 2. verifies the ML-DSA allowance and stores it,
    /// 3. checks that `policy` lets the agent do no more than the allowance: one recipient (the
    ///    provider), one asset, at most `max_amount` in total, Transfer only, no later than expiry,
    ///    and `policy_id` equal to the allowance hash,
    /// 4. revokes the finished policies in `retire` (Sumback keeps 8 active at most), and
    /// 5. calls `approve_policy` on the owner's Sumback wallet (`allowance.wallet`).
    pub fn approve_and_grant(
        env: Env,
        owner: Address,
        pq_key: Option<BytesN<1952>>,
        allowance: Allowance,
        signature: BytesN<3309>,
        policy: Policy,
        retire: Vec<BytesN<32>>,
    ) -> Result<Grant, Error> {
        owner.require_auth();
        if retire.len() > MAX_RETIRE {
            return Err(Error::TooManyToRetire);
        }
        if let Some(key) = pq_key {
            match env
                .storage()
                .persistent()
                .get::<DataKey, BytesN<1952>>(&DataKey::PqKey(owner.clone()))
            {
                None => store_pq_key(&env, &owner, &key),
                Some(stored) if stored == key => {}
                Some(_) => return Err(Error::KeyMismatch),
            }
        }

        let allowance_hash = verify_and_store(&env, &owner, &allowance, &signature)?;
        check_policy(&allowance, &allowance_hash, &policy)?;

        let wallet = SumbackWalletClient::new(&env, &allowance.wallet);
        for hash in retire.iter() {
            wallet.revoke_policy(&hash);
        }
        let policy_hash = wallet.approve_policy(&policy);

        PolicyGranted {
            owner,
            allowance_hash: allowance_hash.clone(),
            policy_hash: policy_hash.clone(),
            retired: retire.len(),
        }
        .publish(&env);

        Ok(Grant { allowance_hash, policy_hash })
    }

    pub fn allowance(env: Env, hash: BytesN<32>) -> Option<ApprovedAllowance> {
        env.storage().persistent().get(&DataKey::Approved(hash))
    }

    /// True if the allowance was approved and has not expired.
    pub fn is_active(env: Env, hash: BytesN<32>) -> bool {
        match Self::allowance(env.clone(), hash) {
            Some(record) => record.allowance.expires_at > env.ledger().timestamp(),
            None => false,
        }
    }
}

fn store_pq_key(env: &Env, owner: &Address, public_key: &BytesN<1952>) {
    let key = DataKey::PqKey(owner.clone());
    env.storage().persistent().set(&key, public_key);
    env.storage().persistent().extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
    PqKeySet { owner: owner.clone() }.publish(env);
}

/// Checks the allowance and its ML-DSA signature, then stores it. The caller has already required
/// the owner's authorization.
fn verify_and_store(
    env: &Env,
    owner: &Address,
    allowance: &Allowance,
    signature: &BytesN<3309>,
) -> Result<BytesN<32>, Error> {
    if allowance.version != ALLOWANCE_VERSION {
        return Err(Error::UnsupportedVersion);
    }
    if allowance.max_amount <= 0 || allowance.min_net_payout < 0 {
        return Err(Error::InvalidAmount);
    }
    if allowance.expires_at <= env.ledger().timestamp() {
        return Err(Error::Expired);
    }
    let nonce_key = DataKey::Nonce(owner.clone(), allowance.nonce);
    if env.storage().persistent().has(&nonce_key) {
        return Err(Error::NonceUsed);
    }
    let public_key: BytesN<1952> = env
        .storage()
        .persistent()
        .get(&DataKey::PqKey(owner.clone()))
        .ok_or(Error::KeyNotSet)?;

    let message: Bytes = allowance.clone().to_xdr(env);
    env.crypto().ml_dsa_65_verify(
        &public_key,
        &message,
        signature,
        &Bytes::from_slice(env, CONTEXT),
    );

    let hash: BytesN<32> = env.crypto().sha256(&message).into();
    let approved_key = DataKey::Approved(hash.clone());
    let record = ApprovedAllowance {
        owner: owner.clone(),
        allowance: allowance.clone(),
        approved_at: env.ledger().timestamp(),
    };
    env.storage().persistent().set(&approved_key, &record);
    env.storage().persistent().set(&nonce_key, &true);
    env.storage().persistent().extend_ttl(&approved_key, TTL_THRESHOLD, TTL_EXTEND_TO);
    env.storage().persistent().extend_ttl(&nonce_key, TTL_THRESHOLD, TTL_EXTEND_TO);

    AllowanceApproved {
        owner: owner.clone(),
        hash: hash.clone(),
        provider: allowance.provider.clone(),
        max_amount: allowance.max_amount,
        expires_at: allowance.expires_at,
    }
    .publish(env);

    Ok(hash)
}

/// The policy may let the agent do no more than the signed allowance.
fn check_policy(allowance: &Allowance, allowance_hash: &BytesN<32>, policy: &Policy) -> Result<(), Error> {
    let single_recipient = policy.allowed_recipients.len() == 1
        && policy.allowed_recipients.get_unchecked(0) == allowance.provider;
    let transfer_only = policy.action_kinds.len() == 1
        && policy.action_kinds.get_unchecked(0) == ActionKind::Transfer
        && policy.service == ServicePermission::Disabled;
    let asset_within = policy.assets.len() == 1 && {
        let limit = policy.assets.get_unchecked(0);
        limit.asset == allowance.asset
            && limit.per_transaction <= allowance.max_amount
            && limit.per_day <= allowance.max_amount
            && matches!(limit.total, Some(total) if total <= allowance.max_amount)
    };
    let ok = policy.schema_version == SUMBACK_SCHEMA_VERSION
        && policy.policy_id == *allowance_hash
        && single_recipient
        && transfer_only
        && asset_within
        && policy.valid_until <= allowance.expires_at;
    if ok {
        Ok(())
    } else {
        Err(Error::PolicyMismatch)
    }
}
