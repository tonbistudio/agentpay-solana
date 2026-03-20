use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::address::SolanaAddress;

/// Identifies a vault key (the admin/owner key).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultKey {
    /// Unique key ID.
    pub id: Uuid,
    /// The Solana public key address.
    pub address: SolanaAddress,
    /// Human-readable label.
    pub label: Option<String>,
    /// When this key was created.
    pub created_at: time::OffsetDateTime,
}

/// Identifies an agent key (issued to an AI agent).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentKey {
    /// Unique agent key ID.
    pub id: Uuid,
    /// The vault key this agent is associated with.
    pub vault_key_id: Uuid,
    /// Human-readable label for the agent.
    pub label: String,
    /// When this agent key was created.
    pub created_at: time::OffsetDateTime,
    /// Whether this agent is currently active.
    pub active: bool,
}

impl VaultKey {
    pub fn new(address: SolanaAddress, label: Option<String>) -> Self {
        Self {
            id: Uuid::new_v4(),
            address,
            label,
            created_at: time::OffsetDateTime::now_utc(),
        }
    }
}

impl AgentKey {
    pub fn new(vault_key_id: Uuid, label: String) -> Self {
        Self {
            id: Uuid::new_v4(),
            vault_key_id,
            label,
            created_at: time::OffsetDateTime::now_utc(),
            active: true,
        }
    }
}
