use serde::{Deserialize, Serialize};
use uuid::Uuid;
use vault_domain::{SolanaAction, SolanaAddress};

/// A pending manual approval request.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PendingApproval {
    pub id: Uuid,
    pub agent_key_id: Uuid,
    pub action: SolanaAction,
    pub cluster: String,
    pub created_at: time::OffsetDateTime,
    pub status: ApprovalStatus,
    /// Human-readable description of what's being approved.
    pub description: String,
    /// Amount in base units.
    pub amount: u128,
    /// Recipient, if applicable.
    pub recipient: Option<SolanaAddress>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum ApprovalStatus {
    Pending,
    Approved,
    Rejected,
    Expired,
}

impl PendingApproval {
    pub fn new(
        id: Uuid,
        agent_key_id: Uuid,
        action: SolanaAction,
        cluster: String,
    ) -> Self {
        let description = action.describe();
        let amount = action.spend_amount_u128();
        let recipient = action.recipient().cloned();
        Self {
            id,
            agent_key_id,
            action,
            cluster,
            created_at: time::OffsetDateTime::now_utc(),
            status: ApprovalStatus::Pending,
            description,
            amount,
            recipient,
        }
    }

    pub fn is_pending(&self) -> bool {
        self.status == ApprovalStatus::Pending
    }

    pub fn approve(&mut self) {
        self.status = ApprovalStatus::Approved;
    }

    pub fn reject(&mut self) {
        self.status = ApprovalStatus::Rejected;
    }

    pub fn expire(&mut self) {
        self.status = ApprovalStatus::Expired;
    }
}
