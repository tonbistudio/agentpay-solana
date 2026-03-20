use uuid::Uuid;
use vault_domain::{SolanaAction, SolanaAddress, VaultSignature};

/// High-level operations available to an agent.
///
/// This trait abstracts over the transport layer (Unix socket, in-memory, etc.)
/// so agent code doesn't need to know how it communicates with the daemon.
#[async_trait::async_trait]
pub trait AgentOperations: Send + Sync {
    /// Transfer native SOL.
    async fn transfer_native(
        &self,
        to: &SolanaAddress,
        lamports: u64,
        cluster: &str,
    ) -> AgentResult<SignResponse>;

    /// Transfer an SPL token.
    async fn transfer_spl(
        &self,
        mint: &SolanaAddress,
        to: &SolanaAddress,
        amount: u64,
        decimals: u8,
        create_ata: bool,
        cluster: &str,
    ) -> AgentResult<SignResponse>;

    /// Sign and broadcast a pre-built transaction.
    async fn broadcast_tx(
        &self,
        serialized_message: Vec<u8>,
        cluster: &str,
        description: Option<String>,
    ) -> AgentResult<SignResponse>;
}

/// Response from a sign request.
#[derive(Debug, Clone)]
pub enum SignResponse {
    /// Transaction signed successfully.
    Signed {
        signature: VaultSignature,
        action: SolanaAction,
    },
    /// Manual approval required.
    ManualApprovalRequired {
        approval_id: Uuid,
        description: String,
    },
    /// Denied by policy.
    Denied {
        reason: String,
    },
}

pub type AgentResult<T> = Result<T, AgentError>;

#[derive(Debug, thiserror::Error)]
pub enum AgentError {
    #[error("not authorized: {0}")]
    NotAuthorized(String),
    #[error("daemon error: {0}")]
    DaemonError(String),
    #[error("transport error: {0}")]
    TransportError(String),
}

/// In-memory agent implementation that talks directly to an InMemoryDaemon.
/// Useful for testing.
pub struct InMemoryAgent {
    daemon: std::sync::Arc<tokio::sync::Mutex<vault_daemon::InMemoryDaemon>>,
    agent_key_id: Uuid,
}

impl InMemoryAgent {
    pub fn new(
        daemon: std::sync::Arc<tokio::sync::Mutex<vault_daemon::InMemoryDaemon>>,
        agent_key_id: Uuid,
    ) -> Self {
        Self {
            daemon,
            agent_key_id,
        }
    }

    async fn sign_action(
        &self,
        action: SolanaAction,
        message: &[u8],
        cluster: &str,
    ) -> AgentResult<SignResponse> {
        let mut daemon = self.daemon.lock().await;
        let result = daemon.sign_for_agent(self.agent_key_id, &action, message, cluster);
        match result {
            vault_daemon::sign::SignResult::Signed { signature, .. } => {
                Ok(SignResponse::Signed {
                    signature,
                    action,
                })
            }
            vault_daemon::sign::SignResult::ManualApprovalRequired {
                approval_id,
                evaluation,
            } => Ok(SignResponse::ManualApprovalRequired {
                approval_id,
                description: format!("{:?}", evaluation.decision),
            }),
            vault_daemon::sign::SignResult::Denied { evaluation } => {
                Ok(SignResponse::Denied {
                    reason: format!("{:?}", evaluation.decision),
                })
            }
            vault_daemon::sign::SignResult::Error(e) => {
                Err(AgentError::DaemonError(e))
            }
        }
    }
}

#[async_trait::async_trait]
impl AgentOperations for InMemoryAgent {
    async fn transfer_native(
        &self,
        to: &SolanaAddress,
        lamports: u64,
        cluster: &str,
    ) -> AgentResult<SignResponse> {
        let action = SolanaAction::NativeTransfer {
            to: to.clone(),
            lamports,
        };
        // In a real implementation, the message would be the serialized transaction
        let message = serde_json::to_vec(&action).unwrap_or_default();
        self.sign_action(action, &message, cluster).await
    }

    async fn transfer_spl(
        &self,
        mint: &SolanaAddress,
        to: &SolanaAddress,
        amount: u64,
        decimals: u8,
        create_ata: bool,
        cluster: &str,
    ) -> AgentResult<SignResponse> {
        let action = SolanaAction::SplTransfer {
            mint: mint.clone(),
            to: to.clone(),
            amount,
            decimals,
            create_ata,
        };
        let message = serde_json::to_vec(&action).unwrap_or_default();
        self.sign_action(action, &message, cluster).await
    }

    async fn broadcast_tx(
        &self,
        serialized_message: Vec<u8>,
        cluster: &str,
        description: Option<String>,
    ) -> AgentResult<SignResponse> {
        let action = SolanaAction::BroadcastTx {
            serialized_message: serialized_message.clone(),
            cluster: cluster.to_string(),
            description,
        };
        self.sign_action(action, &serialized_message, cluster).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use vault_daemon::{DaemonConfig, InMemoryDaemon};
    use vault_domain::{AssetId, policy::PolicyType};

    async fn setup_test_env() -> (
        std::sync::Arc<tokio::sync::Mutex<InMemoryDaemon>>,
        Uuid,
        SolanaAddress,
    ) {
        let mut config = DaemonConfig::default();
        let tmp = std::env::temp_dir().join(format!("solpay-agent-test-{}", Uuid::new_v4()));
        config.state_path = tmp.to_string_lossy().to_string();

        let mut daemon = InMemoryDaemon::new(config);
        let vault_key = daemon.setup(b"test-pass", None).unwrap();
        daemon.authenticate(b"test-pass").unwrap();

        let agent = daemon.create_agent("test-agent".to_string()).unwrap();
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

        let agent_id = agent.id;
        let daemon = std::sync::Arc::new(tokio::sync::Mutex::new(daemon));
        (daemon, agent_id, vault_key.address)
    }

    #[tokio::test]
    async fn agent_transfer_native() {
        let (daemon, agent_id, address) = setup_test_env().await;
        let agent = InMemoryAgent::new(daemon.clone(), agent_id);

        let result = agent
            .transfer_native(&address, 500_000_000, "devnet")
            .await
            .unwrap();

        assert!(matches!(result, SignResponse::Signed { .. }));
    }

    #[tokio::test]
    async fn agent_denied_over_limit() {
        let (daemon, agent_id, address) = setup_test_env().await;
        let agent = InMemoryAgent::new(daemon.clone(), agent_id);

        let result = agent
            .transfer_native(&address, 2_000_000_000, "devnet")
            .await
            .unwrap();

        assert!(matches!(result, SignResponse::Denied { .. }));
    }
}
