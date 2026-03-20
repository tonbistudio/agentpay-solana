use serde::{Deserialize, Serialize};
use uuid::Uuid;

/// A time-bounded lease issued to an agent for daemon access.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Lease {
    pub id: Uuid,
    pub agent_key_id: Uuid,
    pub issued_at: time::OffsetDateTime,
    pub expires_at: time::OffsetDateTime,
    /// Opaque session token.
    pub token: String,
}

impl Lease {
    pub fn new(agent_key_id: Uuid, duration: time::Duration) -> Self {
        let now = time::OffsetDateTime::now_utc();
        let token = Uuid::new_v4().to_string();
        Self {
            id: Uuid::new_v4(),
            agent_key_id,
            issued_at: now,
            expires_at: now + duration,
            token,
        }
    }

    pub fn is_expired(&self) -> bool {
        time::OffsetDateTime::now_utc() > self.expires_at
    }

    pub fn remaining(&self) -> time::Duration {
        let remaining = self.expires_at - time::OffsetDateTime::now_utc();
        if remaining.is_negative() {
            time::Duration::ZERO
        } else {
            remaining
        }
    }
}
