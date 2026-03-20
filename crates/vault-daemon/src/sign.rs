use uuid::Uuid;
use vault_domain::{SolanaAction, SpendEvent, VaultSignature};
use vault_policy::{PolicyDecision, PolicyEngine, PolicyEvaluation};
use vault_signer::VaultSignerBackend;

use crate::daemon::InMemoryDaemon;

/// Result of the sign_for_agent pipeline.
pub enum SignResult {
    /// Signed successfully.
    Signed {
        signature: VaultSignature,
        evaluation: PolicyEvaluation,
        spend_event: SpendEvent,
    },
    /// Policy requires manual approval.
    ManualApprovalRequired {
        approval_id: Uuid,
        evaluation: PolicyEvaluation,
    },
    /// Denied by policy.
    Denied {
        evaluation: PolicyEvaluation,
    },
    /// Error during signing.
    Error(String),
}

impl InMemoryDaemon {
    /// The core signing pipeline:
    /// 1. Validate the agent is authorized
    /// 2. Evaluate policy
    /// 3. If allowed: sign message, record spend event
    /// 4. If manual approval: create pending approval
    /// 5. If denied: return denial
    ///
    /// Simplified from EVM: no nonce check needed (Solana uses recent blockhash).
    pub fn sign_for_agent(
        &mut self,
        agent_key_id: Uuid,
        action: &SolanaAction,
        message: &[u8],
        cluster: &str,
    ) -> SignResult {
        // 1. Validate agent exists and is active
        let agent = match self.state.find_agent_key(agent_key_id) {
            Some(agent) if agent.active => agent.clone(),
            Some(_) => return SignResult::Error("agent key is deactivated".to_string()),
            None => return SignResult::Error("agent key not found".to_string()),
        };

        // 2. Get policies for this agent
        let policies: Vec<_> = self
            .state
            .policies_for_agent(agent.id)
            .into_iter()
            .cloned()
            .collect();

        // 3. Evaluate policy
        let evaluation = PolicyEngine::evaluate(
            action,
            &policies,
            &self.state.spend_history,
            &self.state.destination_overrides,
            cluster,
        );

        match &evaluation.decision {
            PolicyDecision::Allow => {
                // 4. Sign the message
                let signature = match self.signer.sign(message) {
                    Ok(sig) => sig,
                    Err(e) => return SignResult::Error(format!("signing failed: {e}")),
                };

                // 5. Record spend event
                let asset = action.asset_id().unwrap_or(vault_domain::AssetId::NativeSol);
                let spend_event = SpendEvent::new(
                    agent.id,
                    asset,
                    action.spend_amount_u128(),
                    action.recipient().cloned(),
                    cluster.to_string(),
                    action.clone(),
                );
                self.state.spend_history.push(spend_event.clone());

                // Prune if needed
                self.state.prune_spend_history(self.config.max_spend_history);

                SignResult::Signed {
                    signature,
                    evaluation,
                    spend_event,
                }
            }

            PolicyDecision::ManualApprovalRequired { approval_id } => {
                // Create pending approval
                let approval = crate::approval::PendingApproval::new(
                    *approval_id,
                    agent.id,
                    action.clone(),
                    cluster.to_string(),
                );
                self.state.pending_approvals.push(approval);

                SignResult::ManualApprovalRequired {
                    approval_id: *approval_id,
                    evaluation,
                }
            }

            PolicyDecision::Deny { .. } => SignResult::Denied { evaluation },
        }
    }
}
