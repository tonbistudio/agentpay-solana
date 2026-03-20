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
    #[error("serialization error: {0}")]
    SerializationError(String),
}

// ---------------------------------------------------------------------------
// InMemoryAgent — talks directly to an InMemoryDaemon (testing / embedding)
// ---------------------------------------------------------------------------

/// In-memory agent implementation that talks directly to an InMemoryDaemon.
/// Useful for testing and embedded usage.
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

// ---------------------------------------------------------------------------
// SocketAgent — talks to the daemon over Unix domain socket IPC
// ---------------------------------------------------------------------------

/// Agent implementation that communicates with the daemon via Unix domain socket.
///
/// This is the production transport used by the CLI binaries. It obtains a lease
/// from the daemon, then sends signing requests over the socket.
pub struct SocketAgent {
    client: vault_transport_unix::client::DaemonClient,
    agent_key_id: Uuid,
    /// Cached lease token. Lazily obtained on first request.
    lease_token: tokio::sync::Mutex<Option<String>>,
}

impl SocketAgent {
    /// Create a new socket agent.
    pub fn new(socket_path: String, agent_key_id: Uuid) -> Self {
        Self {
            client: vault_transport_unix::client::DaemonClient::new(socket_path),
            agent_key_id,
            lease_token: tokio::sync::Mutex::new(None),
        }
    }

    /// Obtain or reuse a lease token from the daemon.
    async fn ensure_lease(&self) -> AgentResult<String> {
        let mut lease = self.lease_token.lock().await;
        if let Some(token) = lease.as_ref() {
            return Ok(token.clone());
        }

        let request = vault_transport_unix::protocol::DaemonRequest::IssueLease {
            agent_key_id: self.agent_key_id,
        };
        let response = self.client.request(request).await.map_err(|e| {
            AgentError::TransportError(format!("failed to obtain lease: {e}"))
        })?;

        match response {
            vault_transport_unix::protocol::DaemonResponse::Ok { data } => {
                let token = data
                    .get("lease_token")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| {
                        AgentError::DaemonError("lease response missing lease_token".to_string())
                    })?
                    .to_string();
                *lease = Some(token.clone());
                Ok(token)
            }
            vault_transport_unix::protocol::DaemonResponse::Error { message } => {
                Err(AgentError::DaemonError(format!("lease failed: {message}")))
            }
        }
    }

    /// Send a sign request to the daemon and parse the response.
    async fn sign_via_socket(
        &self,
        action: SolanaAction,
        message: &[u8],
        cluster: &str,
    ) -> AgentResult<SignResponse> {
        let lease_token = self.ensure_lease().await?;

        let request = vault_transport_unix::protocol::DaemonRequest::SignForAgent {
            lease_token,
            agent_key_id: self.agent_key_id,
            action: action.clone(),
            message: message.to_vec(),
            cluster: cluster.to_string(),
        };

        let response = self.client.request(request).await.map_err(|e| {
            AgentError::TransportError(format!("sign request failed: {e}"))
        })?;

        match response {
            vault_transport_unix::protocol::DaemonResponse::Ok { data } => {
                let status = data
                    .get("status")
                    .and_then(|v| v.as_str())
                    .unwrap_or("unknown");

                match status {
                    "signed" => {
                        let sig_str = data
                            .get("signature")
                            .and_then(|v| v.as_str())
                            .ok_or_else(|| {
                                AgentError::DaemonError(
                                    "signed response missing signature".to_string(),
                                )
                            })?;
                        let sig_bytes = bs58::decode(sig_str).into_vec().map_err(|e| {
                            AgentError::DaemonError(format!(
                                "failed to decode signature: {e}"
                            ))
                        })?;
                        let signature = VaultSignature::from_slice(&sig_bytes)
                            .map_err(|e| AgentError::DaemonError(format!("invalid signature: {e}")))?;
                        Ok(SignResponse::Signed {
                            signature,
                            action,
                        })
                    }
                    "manual_approval_required" => {
                        let approval_id_str = data
                            .get("approval_id")
                            .and_then(|v| v.as_str())
                            .unwrap_or("");
                        let approval_id =
                            Uuid::parse_str(approval_id_str).unwrap_or_else(|_| Uuid::new_v4());
                        let decision = data
                            .get("decision")
                            .and_then(|v| v.as_str())
                            .unwrap_or("manual approval required")
                            .to_string();
                        Ok(SignResponse::ManualApprovalRequired {
                            approval_id,
                            description: decision,
                        })
                    }
                    "denied" => {
                        let reasons = data
                            .get("reasons")
                            .and_then(|v| v.as_array())
                            .map(|arr| {
                                arr.iter()
                                    .filter_map(|v| v.as_str())
                                    .collect::<Vec<_>>()
                                    .join("; ")
                            })
                            .unwrap_or_else(|| {
                                data.get("decision")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("denied")
                                    .to_string()
                            });
                        Ok(SignResponse::Denied { reason: reasons })
                    }
                    other => Err(AgentError::DaemonError(format!(
                        "unexpected sign status: {other}"
                    ))),
                }
            }
            vault_transport_unix::protocol::DaemonResponse::Error { message } => {
                Err(AgentError::DaemonError(message))
            }
        }
    }

    /// Invalidate the cached lease, forcing re-acquisition on next request.
    pub async fn invalidate_lease(&self) {
        let mut lease = self.lease_token.lock().await;
        *lease = None;
    }
}

#[async_trait::async_trait]
impl AgentOperations for SocketAgent {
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
        let message = serde_json::to_vec(&action).map_err(|e| {
            AgentError::SerializationError(format!("failed to serialize action: {e}"))
        })?;
        self.sign_via_socket(action, &message, cluster).await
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
        let message = serde_json::to_vec(&action).map_err(|e| {
            AgentError::SerializationError(format!("failed to serialize action: {e}"))
        })?;
        self.sign_via_socket(action, &message, cluster).await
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
        self.sign_via_socket(action, &serialized_message, cluster)
            .await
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

    #[tokio::test]
    async fn agent_transfer_spl() {
        let (daemon, agent_id, address) = setup_test_env().await;
        let agent = InMemoryAgent::new(daemon.clone(), agent_id);

        // SPL transfer with no SPL policies configured should be denied
        let mint = SolanaAddress::new("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v").unwrap();
        let result = agent
            .transfer_spl(&mint, &address, 1_000_000, 6, false, "devnet")
            .await
            .unwrap();

        assert!(matches!(result, SignResponse::Denied { .. }));
    }

    #[tokio::test]
    async fn agent_broadcast_tx() {
        let (daemon, agent_id, _) = setup_test_env().await;

        // Add a DailyMaxTxCount policy so BroadcastTx has an applicable policy
        {
            let mut d = daemon.lock().await;
            d.add_policy(
                agent_id,
                PolicyType::DailyMaxTxCount { max_count: 100 },
                None,
            )
            .unwrap();
        }

        let agent = InMemoryAgent::new(daemon.clone(), agent_id);

        let result = agent
            .broadcast_tx(vec![1, 2, 3, 4], "devnet", Some("test tx".to_string()))
            .await
            .unwrap();

        // BroadcastTx with a DailyMaxTxCount policy should be allowed
        assert!(matches!(result, SignResponse::Signed { .. }));
    }

    #[tokio::test]
    async fn agent_broadcast_tx_denied_without_applicable_policy() {
        let (daemon, agent_id, _) = setup_test_env().await;
        let agent = InMemoryAgent::new(daemon.clone(), agent_id);

        let result = agent
            .broadcast_tx(vec![1, 2, 3, 4], "devnet", Some("test tx".to_string()))
            .await
            .unwrap();

        // BroadcastTx with no applicable policies (no DailyMaxTxCount) should be denied
        assert!(matches!(result, SignResponse::Denied { .. }));
    }
}
