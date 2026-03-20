use serde::{Deserialize, Serialize};
use uuid::Uuid;

/// The outcome of policy evaluation.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub enum PolicyDecision {
    /// Transaction is allowed.
    Allow,
    /// Transaction is denied with reason.
    Deny { reason: String },
    /// Transaction requires manual approval.
    ManualApprovalRequired { approval_id: Uuid },
}

/// Full evaluation result with details.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PolicyEvaluation {
    pub decision: PolicyDecision,
    /// Which policies were checked and their individual results.
    pub checks: Vec<PolicyCheck>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PolicyCheck {
    pub policy_id: Uuid,
    pub policy_description: String,
    pub passed: bool,
    pub detail: String,
}

impl PolicyEvaluation {
    pub fn allowed(checks: Vec<PolicyCheck>) -> Self {
        Self {
            decision: PolicyDecision::Allow,
            checks,
        }
    }

    pub fn denied(reason: String, checks: Vec<PolicyCheck>) -> Self {
        Self {
            decision: PolicyDecision::Deny { reason },
            checks,
        }
    }

    pub fn manual_approval(approval_id: Uuid, checks: Vec<PolicyCheck>) -> Self {
        Self {
            decision: PolicyDecision::ManualApprovalRequired { approval_id },
            checks,
        }
    }

    pub fn is_allowed(&self) -> bool {
        matches!(self.decision, PolicyDecision::Allow)
    }

    pub fn is_denied(&self) -> bool {
        matches!(self.decision, PolicyDecision::Deny { .. })
    }

    pub fn requires_approval(&self) -> bool {
        matches!(self.decision, PolicyDecision::ManualApprovalRequired { .. })
    }

    /// Collect IDs of all evaluated policies.
    pub fn evaluated_policy_ids(&self) -> Vec<Uuid> {
        self.checks.iter().map(|c| c.policy_id).collect()
    }
}

/// Human-readable policy explanation report.
///
/// Mirrors the EVM `PolicyExplanation` — provides full transparency into
/// which policies were attached, which matched the action scope, which
/// were evaluated, and what the final decision was.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PolicyExplanation {
    /// Enabled policy IDs attached to the agent (in priority order).
    pub attached_policy_ids: Vec<Uuid>,
    /// Attached policy IDs whose cluster/asset scope matched the action.
    pub applicable_policy_ids: Vec<Uuid>,
    /// Policy IDs evaluated in order up to the decision point.
    pub evaluated_policy_ids: Vec<Uuid>,
    /// Final allow/deny decision with structured reason.
    pub decision: PolicyDecision,
}

/// Structured policy error for programmatic consumption.
///
/// Mirrors the EVM `PolicyError` enum but uses Solana-native terminology
/// (lamports instead of wei, compute-units instead of gas).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, thiserror::Error)]
pub enum PolicyError {
    #[error("no enabled policies attached to this agent key")]
    NoAttachedPolicies,

    #[error("no policy scope matches the action's asset/cluster")]
    NoApplicablePolicies,

    #[error(
        "policy {policy_id} rejected: per-tx max {max_amount} < requested {requested_amount}"
    )]
    PerTxLimitExceeded {
        policy_id: Uuid,
        max_amount: u128,
        requested_amount: u128,
    },

    #[error(
        "policy {policy_id} rejected: window usage {used_amount} + requested {requested_amount} > max {max_amount}"
    )]
    WindowLimitExceeded {
        policy_id: Uuid,
        used_amount: u128,
        requested_amount: u128,
        max_amount: u128,
    },

    #[error(
        "policy {policy_id} rejected: tx count {used_count} + 1 > max {max_count}"
    )]
    TxCountLimitExceeded {
        policy_id: Uuid,
        used_count: u32,
        max_count: u32,
    },

    #[error(
        "policy {policy_id} requires manual approval for amount {requested_amount} in range [{min_amount}..={max_amount}]"
    )]
    ManualApprovalRequired {
        policy_id: Uuid,
        min_amount: u128,
        max_amount: u128,
        requested_amount: u128,
    },
}
