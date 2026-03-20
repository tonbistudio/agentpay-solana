use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::address::SolanaAddress;
use crate::asset::AssetId;

/// Policy types that can be applied to an agent's spending.
///
/// Replaces EVM gas variants with Solana-specific priority fee / compute unit policies.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub enum PolicyType {
    /// Maximum amount per single transaction (in base units).
    PerTxMaxSpending {
        asset: AssetId,
        /// Max amount in base units (u128 to match EVM convention).
        max_amount: u128,
    },

    /// Rolling 24-hour spending limit.
    DailyMaxSpending {
        asset: AssetId,
        max_amount: u128,
    },

    /// Rolling 7-day spending limit.
    WeeklyMaxSpending {
        asset: AssetId,
        max_amount: u128,
    },

    /// Require manual approval for transactions in the given amount range.
    ManualApproval {
        asset: AssetId,
        /// Minimum amount to trigger manual approval (inclusive).
        min_amount: u128,
        /// Maximum amount allowed even with approval (inclusive).
        max_amount: u128,
    },

    /// Maximum number of transactions per rolling 24 hours.
    DailyMaxTxCount {
        max_count: u32,
    },

    /// Maximum priority fee in lamports per transaction.
    PerTxMaxPriorityFee {
        max_lamports: u64,
    },

    /// Maximum compute units per transaction.
    PerTxMaxComputeUnits {
        max_units: u32,
    },
}

/// A spending policy attached to an agent.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpendingPolicy {
    pub id: Uuid,
    pub agent_key_id: Uuid,
    pub policy_type: PolicyType,
    /// Which cluster this policy applies to (None = all clusters).
    pub cluster: Option<String>,
    pub created_at: time::OffsetDateTime,
    pub active: bool,
}

impl SpendingPolicy {
    pub fn new(agent_key_id: Uuid, policy_type: PolicyType, cluster: Option<String>) -> Self {
        Self {
            id: Uuid::new_v4(),
            agent_key_id,
            policy_type,
            cluster,
            created_at: time::OffsetDateTime::now_utc(),
            active: true,
        }
    }
}

/// Configuration for manual approval overlays.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ManualApprovalConfig {
    pub asset: AssetId,
    pub min_amount: u128,
    pub max_amount: u128,
    /// Specific recipients this applies to (empty = all).
    pub recipients: Vec<SolanaAddress>,
}

/// Destination-specific policy override. Can only tighten, never relax.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DestinationOverride {
    pub recipient: SolanaAddress,
    pub asset: AssetId,
    /// Per-tx max (must be <= the global per-tx max).
    pub per_tx_max: Option<u128>,
    /// Daily max (must be <= the global daily max).
    pub daily_max: Option<u128>,
    /// Weekly max (must be <= the global weekly max).
    pub weekly_max: Option<u128>,
}
