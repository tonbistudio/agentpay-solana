use uuid::Uuid;
use zeroize::Zeroizing;
use vault_domain::{
    AdminSession, AgentKey, DestinationOverride, Lease, SolanaAddress, SpendingPolicy,
    VaultKey,
    policy::PolicyType,
    session::AuthLockout,
};
use vault_signer::{SoftwareSignerBackend, VaultSignerBackend};

use crate::approval::{ApprovalStatus, PendingApproval};
use crate::config::DaemonConfig;
use crate::crypto;
use crate::persistence::PersistedDaemonState;

/// In-memory daemon state. Core of the vault system.
///
/// Manages keys, policies, signing, approvals, and leases entirely in memory.
/// Persisted to disk as encrypted blob on state changes.
pub struct InMemoryDaemon {
    pub(crate) config: DaemonConfig,
    pub(crate) state: PersistedDaemonState,
    pub(crate) signer: SoftwareSignerBackend,
    pub(crate) admin_session: Option<AdminSession>,
    pub(crate) agent_leases: Vec<Lease>,
    pub(crate) auth_lockout: AuthLockout,
    /// The vault password hash (kept in memory for re-encryption on state changes).
    vault_password: Option<Zeroizing<Vec<u8>>>,
}

impl InMemoryDaemon {
    pub fn new(config: DaemonConfig) -> Self {
        Self {
            config,
            state: PersistedDaemonState::default(),
            signer: SoftwareSignerBackend::new(),
            admin_session: None,
            agent_leases: Vec::new(),
            auth_lockout: AuthLockout::default(),
            vault_password: None,
        }
    }

    // --- Setup ---

    /// Initialize a new vault: generate key, set password, persist.
    pub fn setup(
        &mut self,
        password: &[u8],
        label: Option<String>,
    ) -> Result<VaultKey, DaemonError> {
        if !self.state.vault_keys.is_empty() {
            return Err(DaemonError::AlreadyInitialized);
        }

        let address = self
            .signer
            .generate()
            .map_err(|e| DaemonError::SignerError(e.to_string()))?;

        let vault_key = VaultKey::new(address, label);
        self.state.vault_keys.push(vault_key.clone());

        // Encrypt and store the secret key
        let secret = self
            .signer
            .export_secret()
            .map_err(|e| DaemonError::SignerError(e.to_string()))?;
        let encrypted_secret = crypto::encrypt(&secret, password)
            .map_err(|e| DaemonError::CryptoError(e.to_string()))?;
        self.state.encrypted_secret_key = Some(encrypted_secret);

        self.vault_password = Some(Zeroizing::new(password.to_vec()));
        self.persist()?;

        Ok(vault_key)
    }

    /// Restore from a backup file.
    pub fn restore(
        &mut self,
        backup_data: &[u8],
        backup_password: &[u8],
        new_password: &[u8],
    ) -> Result<VaultKey, DaemonError> {
        let restored = PersistedDaemonState::decrypt(backup_data, backup_password)
            .map_err(|e| DaemonError::PersistenceError(e.to_string()))?;

        // Decrypt the secret key from the backup
        let encrypted_secret = restored
            .encrypted_secret_key
            .as_ref()
            .ok_or_else(|| DaemonError::NoKeyMaterial)?;
        let secret = crypto::decrypt(encrypted_secret, backup_password)
            .map_err(|e| DaemonError::CryptoError(e.to_string()))?;

        // Import the secret key
        self.signer
            .import_secret(&secret)
            .map_err(|e| DaemonError::SignerError(e.to_string()))?;

        // Re-encrypt the secret with the new password
        let re_encrypted = crypto::encrypt(&secret, new_password)
            .map_err(|e| DaemonError::CryptoError(e.to_string()))?;

        self.state = restored;
        self.state.encrypted_secret_key = Some(re_encrypted);
        self.vault_password = Some(Zeroizing::new(new_password.to_vec()));
        self.persist()?;

        self.state
            .vault_keys
            .first()
            .cloned()
            .ok_or(DaemonError::NoKeyMaterial)
    }

    // --- Authentication ---

    /// Authenticate as admin with the vault password.
    pub fn authenticate(&mut self, password: &[u8]) -> Result<AdminSession, DaemonError> {
        if self.auth_lockout.is_locked() {
            return Err(DaemonError::AccountLocked);
        }

        // Verify by attempting to decrypt the secret key
        let encrypted_secret = self
            .state
            .encrypted_secret_key
            .as_ref()
            .ok_or(DaemonError::NotInitialized)?;

        match crypto::decrypt(encrypted_secret, password) {
            Ok(secret) => {
                // Load the signing key into the signer
                self.signer
                    .import_secret(&secret)
                    .map_err(|e| DaemonError::SignerError(e.to_string()))?;

                self.auth_lockout.record_success();
                self.vault_password = Some(Zeroizing::new(password.to_vec()));

                let session = AdminSession::new(time::Duration::seconds(
                    self.config.admin_session_duration_secs as i64,
                ));
                self.admin_session = Some(session.clone());
                Ok(session)
            }
            Err(_) => {
                self.auth_lockout.record_failure();
                Err(DaemonError::InvalidPassword)
            }
        }
    }

    /// Check if current admin session is valid.
    pub fn is_admin_authenticated(&self) -> bool {
        self.admin_session
            .as_ref()
            .is_some_and(|s| !s.is_expired())
    }

    /// Validate admin session token.
    pub fn validate_admin_token(&self, token: &str) -> bool {
        self.admin_session
            .as_ref()
            .is_some_and(|s| s.token == token && !s.is_expired())
    }

    // --- Agent Management ---

    /// Create a new agent key. Requires admin auth.
    pub fn create_agent(
        &mut self,
        label: String,
    ) -> Result<AgentKey, DaemonError> {
        self.require_admin()?;
        let vault_key_id = self.primary_vault_key_id()?;
        let agent = AgentKey::new(vault_key_id, label);
        self.state.agent_keys.push(agent.clone());
        self.persist()?;
        Ok(agent)
    }

    /// Issue a lease to an agent.
    pub fn issue_lease(&mut self, agent_key_id: Uuid) -> Result<Lease, DaemonError> {
        // Verify agent exists
        self.state
            .find_agent_key(agent_key_id)
            .ok_or(DaemonError::AgentNotFound)?;

        let lease = Lease::new(
            agent_key_id,
            time::Duration::seconds(self.config.agent_lease_duration_secs as i64),
        );
        self.agent_leases.push(lease.clone());
        Ok(lease)
    }

    /// Validate an agent lease token.
    pub fn validate_agent_lease(&self, token: &str) -> Option<&Lease> {
        self.agent_leases
            .iter()
            .find(|l| l.token == token && !l.is_expired())
    }

    // --- Policy Management ---

    /// Add a spending policy for an agent.
    pub fn add_policy(
        &mut self,
        agent_key_id: Uuid,
        policy_type: PolicyType,
        cluster: Option<String>,
    ) -> Result<SpendingPolicy, DaemonError> {
        self.require_admin()?;
        self.state
            .find_agent_key(agent_key_id)
            .ok_or(DaemonError::AgentNotFound)?;

        let policy = SpendingPolicy::new(agent_key_id, policy_type, cluster);
        self.state.policies.push(policy.clone());
        self.persist()?;
        Ok(policy)
    }

    /// Remove a policy by ID.
    pub fn remove_policy(&mut self, policy_id: Uuid) -> Result<(), DaemonError> {
        self.require_admin()?;
        let idx = self
            .state
            .policies
            .iter()
            .position(|p| p.id == policy_id)
            .ok_or(DaemonError::PolicyNotFound)?;
        self.state.policies.remove(idx);
        self.persist()?;
        Ok(())
    }

    /// Add a destination override.
    pub fn add_destination_override(
        &mut self,
        override_config: DestinationOverride,
    ) -> Result<(), DaemonError> {
        self.require_admin()?;
        self.state.destination_overrides.push(override_config);
        self.persist()?;
        Ok(())
    }

    // --- Manual Approvals ---

    /// List pending approvals.
    pub fn list_pending_approvals(&self) -> Vec<&PendingApproval> {
        self.state
            .pending_approvals
            .iter()
            .filter(|a| a.is_pending())
            .collect()
    }

    /// Approve a pending request.
    pub fn approve(&mut self, approval_id: Uuid) -> Result<(), DaemonError> {
        self.require_admin()?;
        let approval = self
            .state
            .pending_approvals
            .iter_mut()
            .find(|a| a.id == approval_id && a.status == ApprovalStatus::Pending)
            .ok_or(DaemonError::ApprovalNotFound)?;
        approval.approve();
        self.persist()?;
        Ok(())
    }

    /// Reject a pending request.
    pub fn reject(&mut self, approval_id: Uuid) -> Result<(), DaemonError> {
        self.require_admin()?;
        let approval = self
            .state
            .pending_approvals
            .iter_mut()
            .find(|a| a.id == approval_id && a.status == ApprovalStatus::Pending)
            .ok_or(DaemonError::ApprovalNotFound)?;
        approval.reject();
        self.persist()?;
        Ok(())
    }

    // --- Queries ---

    pub fn wallet_address(&self) -> Result<SolanaAddress, DaemonError> {
        self.signer
            .public_address()
            .map_err(|e| DaemonError::SignerError(e.to_string()))
    }

    pub fn vault_keys(&self) -> &[VaultKey] {
        &self.state.vault_keys
    }

    pub fn agent_keys(&self) -> &[AgentKey] {
        &self.state.agent_keys
    }

    pub fn policies(&self) -> &[SpendingPolicy] {
        &self.state.policies
    }

    pub fn spend_history(&self) -> &[vault_domain::SpendEvent] {
        &self.state.spend_history
    }

    /// Export encrypted state for backup.
    pub fn export_backup(&self, password: &[u8]) -> Result<Vec<u8>, DaemonError> {
        self.state
            .encrypt(password)
            .map_err(|e| DaemonError::PersistenceError(e.to_string()))
    }

    // --- Internal ---

    fn require_admin(&self) -> Result<(), DaemonError> {
        if !self.is_admin_authenticated() {
            return Err(DaemonError::NotAuthenticated);
        }
        Ok(())
    }

    fn primary_vault_key_id(&self) -> Result<Uuid, DaemonError> {
        self.state
            .vault_keys
            .first()
            .map(|k| k.id)
            .ok_or(DaemonError::NotInitialized)
    }

    fn persist(&self) -> Result<(), DaemonError> {
        if let Some(password) = &self.vault_password {
            self.state
                .save(&self.config.state_path, password)
                .map_err(|e| DaemonError::PersistenceError(e.to_string()))?;
        }
        Ok(())
    }
}

#[derive(Debug, thiserror::Error)]
pub enum DaemonError {
    #[error("vault already initialized")]
    AlreadyInitialized,
    #[error("vault not initialized")]
    NotInitialized,
    #[error("invalid password")]
    InvalidPassword,
    #[error("account locked due to too many failed attempts")]
    AccountLocked,
    #[error("not authenticated")]
    NotAuthenticated,
    #[error("agent not found")]
    AgentNotFound,
    #[error("policy not found")]
    PolicyNotFound,
    #[error("approval not found")]
    ApprovalNotFound,
    #[error("no key material")]
    NoKeyMaterial,
    #[error("signer error: {0}")]
    SignerError(String),
    #[error("crypto error: {0}")]
    CryptoError(String),
    #[error("persistence error: {0}")]
    PersistenceError(String),
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sign::SignResult;
    use vault_domain::AssetId;

    fn test_daemon() -> InMemoryDaemon {
        let mut config = DaemonConfig::default();
        // Use a temp path for testing
        let tmp = std::env::temp_dir().join(format!("solpay-test-{}", uuid::Uuid::new_v4()));
        config.state_path = tmp.to_string_lossy().to_string();
        InMemoryDaemon::new(config)
    }

    #[test]
    fn full_lifecycle() {
        let mut daemon = test_daemon();

        // Setup
        let vault_key = daemon.setup(b"test-password", Some("test".to_string())).unwrap();
        assert!(!vault_key.address.as_str().is_empty());

        // Authenticate
        let session = daemon.authenticate(b"test-password").unwrap();
        assert!(!session.token.is_empty());
        assert!(daemon.is_admin_authenticated());

        // Create agent
        let agent = daemon.create_agent("test-agent".to_string()).unwrap();
        assert_eq!(agent.label, "test-agent");

        // Add policy
        let policy = daemon
            .add_policy(
                agent.id,
                PolicyType::PerTxMaxSpending {
                    asset: AssetId::NativeSol,
                    max_amount: 1_000_000_000,
                },
                None,
            )
            .unwrap();
        assert!(policy.active);

        // Sign within policy
        let action = vault_domain::SolanaAction::NativeTransfer {
            to: vault_key.address.clone(),
            lamports: 500_000_000,
        };
        let result = daemon.sign_for_agent(agent.id, &action, b"test-message", "devnet");
        match result {
            SignResult::Signed { signature, .. } => {
                assert_eq!(signature.bytes.len(), 64);
            }
            _ => panic!("expected Signed"),
        }

        // Sign exceeding policy
        let big_action = vault_domain::SolanaAction::NativeTransfer {
            to: vault_key.address.clone(),
            lamports: 2_000_000_000,
        };
        let result = daemon.sign_for_agent(agent.id, &big_action, b"big-message", "devnet");
        assert!(matches!(result, SignResult::Denied { .. }));

        // Cleanup temp file
        let _ = std::fs::remove_file(&daemon.config.state_path);
    }

    #[test]
    fn wrong_password_lockout() {
        let mut daemon = test_daemon();
        daemon.setup(b"correct", None).unwrap();

        for _ in 0..5 {
            assert!(daemon.authenticate(b"wrong").is_err());
        }

        // Should be locked now
        assert!(daemon.authenticate(b"correct").is_err());

        // Cleanup
        let _ = std::fs::remove_file(&daemon.config.state_path);
    }

    #[test]
    fn manual_approval_flow() {
        let mut daemon = test_daemon();
        let vault_key = daemon.setup(b"pass", None).unwrap();
        daemon.authenticate(b"pass").unwrap();

        let agent = daemon.create_agent("agent".to_string()).unwrap();

        // Add per-tx policy (allows up to 1 SOL)
        daemon
            .add_policy(
                agent.id,
                PolicyType::PerTxMaxSpending {
                    asset: AssetId::NativeSol,
                    max_amount: 1_000_000_000,
                },
                None,
            )
            .unwrap();

        // Add manual approval for 0.5-0.9 SOL
        daemon
            .add_policy(
                agent.id,
                PolicyType::ManualApproval {
                    asset: AssetId::NativeSol,
                    min_amount: 500_000_000,
                    max_amount: 900_000_000,
                },
                None,
            )
            .unwrap();

        // Send 0.7 SOL — should trigger manual approval
        let action = vault_domain::SolanaAction::NativeTransfer {
            to: vault_key.address,
            lamports: 700_000_000,
        };
        let result = daemon.sign_for_agent(agent.id, &action, b"msg", "devnet");
        let approval_id = match result {
            SignResult::ManualApprovalRequired { approval_id, .. } => approval_id,
            _ => panic!("expected ManualApprovalRequired"),
        };

        // List pending
        assert_eq!(daemon.list_pending_approvals().len(), 1);

        // Approve
        daemon.approve(approval_id).unwrap();
        assert_eq!(daemon.list_pending_approvals().len(), 0);

        // Cleanup
        let _ = std::fs::remove_file(&daemon.config.state_path);
    }
}
