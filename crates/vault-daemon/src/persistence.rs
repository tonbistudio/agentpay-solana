use serde::{Deserialize, Serialize};
use uuid::Uuid;
use vault_domain::{AgentKey, DestinationOverride, SpendEvent, SpendingPolicy, VaultKey};

use crate::approval::PendingApproval;
use crate::crypto;

/// The persisted state of the daemon, encrypted at rest.
///
/// No nonce state (removed from EVM): Solana uses recent blockhash.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PersistedDaemonState {
    /// Version for forward compatibility.
    pub version: u32,
    /// Vault keys (admin keys).
    pub vault_keys: Vec<VaultKey>,
    /// Agent keys.
    pub agent_keys: Vec<AgentKey>,
    /// Spending policies.
    pub policies: Vec<SpendingPolicy>,
    /// Destination overrides.
    pub destination_overrides: Vec<DestinationOverride>,
    /// Spend history for rolling window calculations.
    pub spend_history: Vec<SpendEvent>,
    /// Pending manual approvals.
    pub pending_approvals: Vec<PendingApproval>,
    /// The encrypted secret key bytes (encrypted separately with vault password).
    pub encrypted_secret_key: Option<Vec<u8>>,
}

impl Default for PersistedDaemonState {
    fn default() -> Self {
        Self {
            version: 1,
            vault_keys: Vec::new(),
            agent_keys: Vec::new(),
            policies: Vec::new(),
            destination_overrides: Vec::new(),
            spend_history: Vec::new(),
            pending_approvals: Vec::new(),
            encrypted_secret_key: None,
        }
    }
}

impl PersistedDaemonState {
    /// Serialize and encrypt the state with the given password.
    pub fn encrypt(&self, password: &[u8]) -> Result<Vec<u8>, PersistenceError> {
        let json = serde_json::to_vec(self)
            .map_err(|e| PersistenceError::SerializationFailed(e.to_string()))?;
        crypto::encrypt(&json, password)
            .map_err(|e| PersistenceError::EncryptionFailed(e.to_string()))
    }

    /// Decrypt and deserialize the state.
    pub fn decrypt(data: &[u8], password: &[u8]) -> Result<Self, PersistenceError> {
        let json = crypto::decrypt(data, password)
            .map_err(|e| PersistenceError::DecryptionFailed(e.to_string()))?;
        serde_json::from_slice(&json)
            .map_err(|e| PersistenceError::DeserializationFailed(e.to_string()))
    }

    /// Save to disk.
    pub fn save(&self, path: &str, password: &[u8]) -> Result<(), PersistenceError> {
        let encrypted = self.encrypt(password)?;
        if let Some(parent) = std::path::Path::new(path).parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| PersistenceError::IoError(e.to_string()))?;
        }
        std::fs::write(path, &encrypted)
            .map_err(|e| PersistenceError::IoError(e.to_string()))
    }

    /// Load from disk.
    pub fn load(path: &str, password: &[u8]) -> Result<Self, PersistenceError> {
        let data = std::fs::read(path)
            .map_err(|e| PersistenceError::IoError(e.to_string()))?;
        Self::decrypt(&data, password)
    }

    /// Prune spend history to the given maximum entries (oldest first).
    pub fn prune_spend_history(&mut self, max_entries: usize) {
        if self.spend_history.len() > max_entries {
            self.spend_history
                .sort_by(|a, b| a.signed_at.cmp(&b.signed_at));
            let excess = self.spend_history.len() - max_entries;
            self.spend_history.drain(..excess);
        }
    }

    pub fn find_agent_key(&self, id: Uuid) -> Option<&AgentKey> {
        self.agent_keys.iter().find(|k| k.id == id)
    }

    pub fn find_vault_key(&self, id: Uuid) -> Option<&VaultKey> {
        self.vault_keys.iter().find(|k| k.id == id)
    }

    pub fn policies_for_agent(&self, agent_key_id: Uuid) -> Vec<&SpendingPolicy> {
        self.policies
            .iter()
            .filter(|p| p.agent_key_id == agent_key_id)
            .collect()
    }
}

#[derive(Debug, thiserror::Error)]
pub enum PersistenceError {
    #[error("serialization failed: {0}")]
    SerializationFailed(String),
    #[error("deserialization failed: {0}")]
    DeserializationFailed(String),
    #[error("encryption failed: {0}")]
    EncryptionFailed(String),
    #[error("decryption failed: {0}")]
    DecryptionFailed(String),
    #[error("IO error: {0}")]
    IoError(String),
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encrypt_decrypt_roundtrip() {
        let state = PersistedDaemonState::default();
        let password = b"test-password";

        let encrypted = state.encrypt(password).unwrap();
        let decrypted = PersistedDaemonState::decrypt(&encrypted, password).unwrap();

        assert_eq!(decrypted.version, state.version);
    }

    #[test]
    fn wrong_password_fails() {
        let state = PersistedDaemonState::default();
        let encrypted = state.encrypt(b"correct").unwrap();
        assert!(PersistedDaemonState::decrypt(&encrypted, b"wrong").is_err());
    }
}
