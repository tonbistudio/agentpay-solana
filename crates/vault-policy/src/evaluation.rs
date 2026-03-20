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
}
