use serde::{Deserialize, Serialize};
use uuid::Uuid;

/// An admin session, created after successful authentication.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdminSession {
    pub id: Uuid,
    pub created_at: time::OffsetDateTime,
    pub expires_at: time::OffsetDateTime,
    /// Session token for subsequent requests.
    pub token: String,
}

impl AdminSession {
    pub fn new(duration: time::Duration) -> Self {
        let now = time::OffsetDateTime::now_utc();
        Self {
            id: Uuid::new_v4(),
            created_at: now,
            expires_at: now + duration,
            token: Uuid::new_v4().to_string(),
        }
    }

    pub fn is_expired(&self) -> bool {
        time::OffsetDateTime::now_utc() > self.expires_at
    }
}

/// Tracks failed login attempts for lockout.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuthLockout {
    pub failed_attempts: u32,
    pub last_attempt: Option<time::OffsetDateTime>,
    pub locked_until: Option<time::OffsetDateTime>,
}

impl Default for AuthLockout {
    fn default() -> Self {
        Self {
            failed_attempts: 0,
            last_attempt: None,
            locked_until: None,
        }
    }
}

impl AuthLockout {
    /// Maximum failed attempts before lockout.
    pub const MAX_ATTEMPTS: u32 = 5;
    /// Lockout duration.
    pub const LOCKOUT_DURATION: time::Duration = time::Duration::minutes(15);

    pub fn record_failure(&mut self) {
        self.failed_attempts += 1;
        self.last_attempt = Some(time::OffsetDateTime::now_utc());
        if self.failed_attempts >= Self::MAX_ATTEMPTS {
            self.locked_until =
                Some(time::OffsetDateTime::now_utc() + Self::LOCKOUT_DURATION);
        }
    }

    pub fn record_success(&mut self) {
        self.failed_attempts = 0;
        self.last_attempt = None;
        self.locked_until = None;
    }

    pub fn is_locked(&self) -> bool {
        if let Some(until) = self.locked_until {
            time::OffsetDateTime::now_utc() < until
        } else {
            false
        }
    }
}
