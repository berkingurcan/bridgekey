//! The parts of the Sumback smart wallet (stellar-agent-auth) that BridgeKey calls.
//!
//! These types mirror `stellar-agent-auth/contracts/shared-types` field for field and variant for
//! variant. Soroban encodes a struct as a map keyed by field name and an enum by variant name, so
//! the mirror is wire-compatible even though the two crates build against different SDK versions.
//! Keep them in sync with Sumback's `Policy` (shared-types/src/policy.rs).

use soroban_sdk::{contractclient, contracttype, Address, BytesN, Env, Vec};

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq, Ord, PartialOrd)]
pub enum CheckKind {
    Code,
    Endpoint,
    Media,
    Metadata,
    SignerAccount,
    SignerHistory,
    ThreatFeed,
    Token,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq, Ord, PartialOrd)]
pub enum ActionKind {
    ServicePayment,
    Transfer,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ServiceRule {
    pub contract: Address,
    pub service_id: BytesN<32>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum ServicePermission {
    Disabled,
    Restricted(ServiceRule),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AssetLimit {
    pub asset: Address,
    pub per_transaction: i128,
    pub per_day: i128,
    pub total: Option<i128>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Policy {
    pub schema_version: u32,
    pub policy_id: BytesN<32>,
    pub agent_id: u64,
    pub revision: u64,
    pub signer: Address,
    pub provider: Address,
    pub required_checks: Vec<CheckKind>,
    pub max_assessment_age: u64,
    pub max_risk_score: u32,
    pub assets: Vec<AssetLimit>,
    pub allowed_recipients: Vec<Address>,
    pub blocked_recipients: Vec<Address>,
    pub valid_after: u64,
    pub valid_until: u64,
    pub action_kinds: Vec<ActionKind>,
    pub service: ServicePermission,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AssetSpend {
    pub asset: Address,
    pub amount: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PolicyState {
    pub policy_hash: BytesN<32>,
    pub revoked: bool,
    pub next_sequence: u64,
    pub utc_day: u64,
    pub daily_spend: Vec<AssetSpend>,
    pub total_spend: Vec<AssetSpend>,
}

/// Owner-only entry points of the Sumback wallet. Each calls `owner.require_auth()`.
#[allow(dead_code)]
#[contractclient(name = "SumbackWalletClient")]
pub trait SumbackWallet {
    fn approve_policy(env: Env, policy: Policy) -> BytesN<32>;
    fn revoke_policy(env: Env, policy_hash: BytesN<32>) -> PolicyState;
}
