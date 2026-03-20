use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::action::SolanaAction;
use crate::address::SolanaAddress;
use crate::asset::AssetId;

/// A record of a signed spend event (for policy window accounting).
///
/// Spend events are recorded at sign-time (not settlement-time) to prevent
/// agents from racing the policy engine by submitting many requests concurrently.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpendEvent {
    pub id: Uuid,
    /// The agent that requested this spend.
    pub agent_key_id: Uuid,
    /// The asset spent.
    pub asset: AssetId,
    /// Amount in base units (u128 to match EVM convention).
    pub amount: u128,
    /// Recipient address, if applicable.
    pub recipient: Option<SolanaAddress>,
    /// The cluster this spend occurred on.
    pub cluster: String,
    /// The action that was signed.
    pub action: SolanaAction,
    /// When the spend was signed.
    pub signed_at: time::OffsetDateTime,
    /// Solana transaction signature, if broadcast.
    pub tx_signature: Option<String>,
}

impl SpendEvent {
    pub fn new(
        agent_key_id: Uuid,
        asset: AssetId,
        amount: u128,
        recipient: Option<SolanaAddress>,
        cluster: String,
        action: SolanaAction,
    ) -> Self {
        Self {
            id: Uuid::new_v4(),
            agent_key_id,
            asset,
            amount,
            recipient,
            cluster,
            action,
            signed_at: time::OffsetDateTime::now_utc(),
            tx_signature: None,
        }
    }
}
