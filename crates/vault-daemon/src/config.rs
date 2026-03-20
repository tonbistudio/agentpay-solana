use serde::{Deserialize, Serialize};

/// Daemon configuration.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DaemonConfig {
    /// Path to the encrypted state file.
    pub state_path: String,
    /// Path to the Unix socket.
    pub socket_path: String,
    /// Admin session duration in seconds.
    pub admin_session_duration_secs: u64,
    /// Agent lease duration in seconds.
    pub agent_lease_duration_secs: u64,
    /// Maximum spend history entries to retain.
    pub max_spend_history: usize,
}

impl Default for DaemonConfig {
    fn default() -> Self {
        Self {
            state_path: default_state_path(),
            socket_path: default_socket_path(),
            admin_session_duration_secs: 3600,     // 1 hour
            agent_lease_duration_secs: 86400,       // 24 hours
            max_spend_history: 10_000,
        }
    }
}

fn default_state_path() -> String {
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .unwrap_or_else(|_| ".".to_string());
    format!("{home}/.solpay/vault.enc")
}

fn default_socket_path() -> String {
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .unwrap_or_else(|_| ".".to_string());
    format!("{home}/.solpay/daemon.sock")
}
