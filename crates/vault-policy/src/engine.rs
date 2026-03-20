use uuid::Uuid;
use vault_domain::{
    AssetId, DestinationOverride, SolanaAction, SolanaAddress, SpendEvent, SpendingPolicy,
    policy::PolicyType,
};

use crate::evaluation::{PolicyCheck, PolicyEvaluation};

/// Stateless policy engine. Evaluates actions against a set of policies
/// and historical spend events.
///
/// All methods are pure functions — no internal state.
pub struct PolicyEngine;

impl PolicyEngine {
    /// Evaluate an action against the given policies and spend history.
    ///
    /// Returns `Allow`, `Deny`, or `ManualApprovalRequired`.
    ///
    /// Rules:
    /// - All applicable policies must pass independently.
    /// - If any policy denies, the request is denied.
    /// - If no policies apply, returns `Deny` with "no applicable policies".
    /// - Destination overrides can only tighten limits.
    pub fn evaluate(
        action: &SolanaAction,
        policies: &[SpendingPolicy],
        spend_history: &[SpendEvent],
        destination_overrides: &[DestinationOverride],
        cluster: &str,
    ) -> PolicyEvaluation {
        let asset = action.asset_id();
        let amount = action.spend_amount_u128();
        let recipient = action.recipient();

        // Filter to active policies for this cluster
        let applicable: Vec<&SpendingPolicy> = policies
            .iter()
            .filter(|p| p.active)
            .filter(|p| match &p.cluster {
                Some(c) => c == cluster,
                None => true,
            })
            .collect();

        if applicable.is_empty() {
            return PolicyEvaluation::denied(
                "no applicable policies configured".to_string(),
                vec![],
            );
        }

        // Check if any policy applies to this asset
        let asset_applicable: Vec<&SpendingPolicy> = applicable
            .iter()
            .filter(|p| Self::policy_applies_to_action(&p.policy_type, &asset, action))
            .copied()
            .collect();

        if asset_applicable.is_empty() {
            if asset.is_some() {
                return PolicyEvaluation::denied(
                    format!("no policies configured for asset {:?}", asset),
                    vec![],
                );
            } else {
                // BroadcastTx and other non-asset actions: no applicable policies at all
                return PolicyEvaluation::denied(
                    "no applicable policies for this action".to_string(),
                    vec![],
                );
            }
        }

        let mut checks = Vec::new();
        let mut manual_approval_id: Option<Uuid> = None;

        for policy in &asset_applicable {
            let (passed, detail) = Self::check_policy(
                &policy.policy_type,
                amount,
                spend_history,
                policy.agent_key_id,
                recipient,
                destination_overrides,
            );

            if !passed {
                if let PolicyType::ManualApproval { .. } = &policy.policy_type {
                    let approval_id = Uuid::new_v4();
                    manual_approval_id = Some(approval_id);
                    checks.push(PolicyCheck {
                        policy_id: policy.id,
                        policy_description: format!("{:?}", policy.policy_type),
                        passed: false,
                        detail: detail.clone(),
                    });
                    continue;
                }

                checks.push(PolicyCheck {
                    policy_id: policy.id,
                    policy_description: format!("{:?}", policy.policy_type),
                    passed: false,
                    detail: detail.clone(),
                });
                return PolicyEvaluation::denied(detail, checks);
            }

            checks.push(PolicyCheck {
                policy_id: policy.id,
                policy_description: format!("{:?}", policy.policy_type),
                passed: true,
                detail,
            });
        }

        if let Some(approval_id) = manual_approval_id {
            return PolicyEvaluation::manual_approval(approval_id, checks);
        }

        PolicyEvaluation::allowed(checks)
    }

    fn policy_applies_to_action(
        policy_type: &PolicyType,
        action_asset: &Option<AssetId>,
        _action: &SolanaAction,
    ) -> bool {
        match policy_type {
            PolicyType::PerTxMaxSpending { asset, .. }
            | PolicyType::DailyMaxSpending { asset, .. }
            | PolicyType::WeeklyMaxSpending { asset, .. }
            | PolicyType::ManualApproval { asset, .. } => {
                action_asset.as_ref() == Some(asset)
            }
            PolicyType::DailyMaxTxCount { .. } => true,
            PolicyType::PerTxMaxPriorityFee { .. } | PolicyType::PerTxMaxComputeUnits { .. } => {
                true
            }
        }
    }

    fn check_policy(
        policy_type: &PolicyType,
        amount: u128,
        spend_history: &[SpendEvent],
        agent_key_id: Uuid,
        recipient: Option<&SolanaAddress>,
        destination_overrides: &[DestinationOverride],
    ) -> (bool, String) {
        match policy_type {
            PolicyType::PerTxMaxSpending { asset, max_amount } => {
                let effective_max = Self::effective_per_tx_max(
                    *max_amount,
                    recipient,
                    asset,
                    destination_overrides,
                );
                if amount <= effective_max {
                    (true, format!("{amount} <= {effective_max} per-tx limit"))
                } else {
                    (
                        false,
                        format!("{amount} exceeds {effective_max} per-tx limit"),
                    )
                }
            }

            PolicyType::DailyMaxSpending { asset, max_amount } => {
                let window = time::Duration::hours(24);
                let spent = Self::window_spend(spend_history, agent_key_id, asset, window);
                let effective_max = Self::effective_daily_max(
                    *max_amount,
                    recipient,
                    asset,
                    destination_overrides,
                );
                let total = spent + amount;
                if total <= effective_max {
                    (
                        true,
                        format!("{total} <= {effective_max} daily limit (used: {spent})"),
                    )
                } else {
                    (
                        false,
                        format!(
                            "{total} exceeds {effective_max} daily limit (used: {spent})"
                        ),
                    )
                }
            }

            PolicyType::WeeklyMaxSpending { asset, max_amount } => {
                let window = time::Duration::days(7);
                let spent = Self::window_spend(spend_history, agent_key_id, asset, window);
                let effective_max = Self::effective_weekly_max(
                    *max_amount,
                    recipient,
                    asset,
                    destination_overrides,
                );
                let total = spent + amount;
                if total <= effective_max {
                    (
                        true,
                        format!("{total} <= {effective_max} weekly limit (used: {spent})"),
                    )
                } else {
                    (
                        false,
                        format!(
                            "{total} exceeds {effective_max} weekly limit (used: {spent})"
                        ),
                    )
                }
            }

            PolicyType::ManualApproval {
                min_amount,
                max_amount,
                ..
            } => {
                if amount >= *min_amount && amount <= *max_amount {
                    (
                        false,
                        format!(
                            "amount {amount} in manual approval range [{min_amount}, {max_amount}]"
                        ),
                    )
                } else if amount > *max_amount {
                    (false, format!("amount {amount} exceeds manual approval max {max_amount}"))
                } else {
                    (true, format!("amount {amount} below manual approval threshold"))
                }
            }

            PolicyType::DailyMaxTxCount { max_count } => {
                let window = time::Duration::hours(24);
                let cutoff = time::OffsetDateTime::now_utc() - window;
                let count = spend_history
                    .iter()
                    .filter(|e| e.agent_key_id == agent_key_id && e.signed_at > cutoff)
                    .count() as u32;
                let next = count + 1;
                if next <= *max_count {
                    (true, format!("tx count {next} <= {max_count} daily limit"))
                } else {
                    (
                        false,
                        format!("tx count {next} exceeds {max_count} daily limit"),
                    )
                }
            }

            PolicyType::PerTxMaxPriorityFee { .. } => {
                // Priority fee check is done at TX construction time, not here
                (true, "priority fee checked at construction".to_string())
            }

            PolicyType::PerTxMaxComputeUnits { .. } => {
                // Compute units check is done at TX construction time, not here
                (true, "compute units checked at construction".to_string())
            }
        }
    }

    /// Sum of spend amounts in the given window for a specific agent and asset.
    fn window_spend(
        history: &[SpendEvent],
        agent_key_id: Uuid,
        asset: &AssetId,
        window: time::Duration,
    ) -> u128 {
        let cutoff = time::OffsetDateTime::now_utc() - window;
        history
            .iter()
            .filter(|e| {
                e.agent_key_id == agent_key_id
                    && e.asset == *asset
                    && e.signed_at > cutoff
            })
            .map(|e| e.amount)
            .sum()
    }

    /// Apply destination override for per-tx max (can only tighten).
    fn effective_per_tx_max(
        global_max: u128,
        recipient: Option<&SolanaAddress>,
        asset: &AssetId,
        overrides: &[DestinationOverride],
    ) -> u128 {
        if let Some(recip) = recipient {
            for ovr in overrides {
                if ovr.recipient == *recip && ovr.asset == *asset {
                    if let Some(per_tx) = ovr.per_tx_max {
                        return per_tx.min(global_max);
                    }
                }
            }
        }
        global_max
    }

    fn effective_daily_max(
        global_max: u128,
        recipient: Option<&SolanaAddress>,
        asset: &AssetId,
        overrides: &[DestinationOverride],
    ) -> u128 {
        if let Some(recip) = recipient {
            for ovr in overrides {
                if ovr.recipient == *recip && ovr.asset == *asset {
                    if let Some(daily) = ovr.daily_max {
                        return daily.min(global_max);
                    }
                }
            }
        }
        global_max
    }

    fn effective_weekly_max(
        global_max: u128,
        recipient: Option<&SolanaAddress>,
        asset: &AssetId,
        overrides: &[DestinationOverride],
    ) -> u128 {
        if let Some(recip) = recipient {
            for ovr in overrides {
                if ovr.recipient == *recip && ovr.asset == *asset {
                    if let Some(weekly) = ovr.weekly_max {
                        return weekly.min(global_max);
                    }
                }
            }
        }
        global_max
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use vault_domain::{SolanaAddress, SpendingPolicy};

    fn test_agent_id() -> Uuid {
        Uuid::parse_str("00000000-0000-0000-0000-000000000001").unwrap()
    }

    fn test_recipient() -> SolanaAddress {
        SolanaAddress::new("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v").unwrap()
    }

    fn sol_policies(agent_id: Uuid) -> Vec<SpendingPolicy> {
        vec![
            SpendingPolicy::new(
                agent_id,
                PolicyType::PerTxMaxSpending {
                    asset: AssetId::NativeSol,
                    max_amount: 1_000_000_000, // 1 SOL
                },
                None,
            ),
            SpendingPolicy::new(
                agent_id,
                PolicyType::DailyMaxSpending {
                    asset: AssetId::NativeSol,
                    max_amount: 5_000_000_000, // 5 SOL
                },
                None,
            ),
            SpendingPolicy::new(
                agent_id,
                PolicyType::WeeklyMaxSpending {
                    asset: AssetId::NativeSol,
                    max_amount: 20_000_000_000, // 20 SOL
                },
                None,
            ),
        ]
    }

    #[test]
    fn allow_within_limits() {
        let agent_id = test_agent_id();
        let action = SolanaAction::NativeTransfer {
            to: test_recipient(),
            lamports: 500_000_000, // 0.5 SOL
        };
        let result = PolicyEngine::evaluate(
            &action,
            &sol_policies(agent_id),
            &[],
            &[],
            "devnet",
        );
        assert!(result.is_allowed());
    }

    #[test]
    fn deny_exceeds_per_tx() {
        let agent_id = test_agent_id();
        let action = SolanaAction::NativeTransfer {
            to: test_recipient(),
            lamports: 2_000_000_000, // 2 SOL > 1 SOL limit
        };
        let result = PolicyEngine::evaluate(
            &action,
            &sol_policies(agent_id),
            &[],
            &[],
            "devnet",
        );
        assert!(result.is_denied());
    }

    #[test]
    fn deny_exceeds_daily() {
        let agent_id = test_agent_id();
        let action = SolanaAction::NativeTransfer {
            to: test_recipient(),
            lamports: 500_000_000,
        };

        // Simulate 9 previous spends of 0.5 SOL = 4.5 SOL used
        let mut history = Vec::new();
        for _ in 0..9 {
            history.push(SpendEvent::new(
                agent_id,
                AssetId::NativeSol,
                500_000_000,
                Some(test_recipient()),
                "devnet".to_string(),
                action.clone(),
            ));
        }

        // 4.5 + 0.5 = 5.0, exactly at limit
        let result = PolicyEngine::evaluate(
            &action,
            &sol_policies(agent_id),
            &history,
            &[],
            "devnet",
        );
        assert!(result.is_allowed());

        // Add one more -> 5.0 + 0.5 = 5.5, exceeds
        history.push(SpendEvent::new(
            agent_id,
            AssetId::NativeSol,
            500_000_000,
            Some(test_recipient()),
            "devnet".to_string(),
            action.clone(),
        ));
        let result = PolicyEngine::evaluate(
            &action,
            &sol_policies(agent_id),
            &history,
            &[],
            "devnet",
        );
        assert!(result.is_denied());
    }

    #[test]
    fn manual_approval_in_range() {
        let agent_id = test_agent_id();
        let mut policies = sol_policies(agent_id);
        policies.push(SpendingPolicy::new(
            agent_id,
            PolicyType::ManualApproval {
                asset: AssetId::NativeSol,
                min_amount: 500_000_000,
                max_amount: 900_000_000,
            },
            None,
        ));

        let action = SolanaAction::NativeTransfer {
            to: test_recipient(),
            lamports: 700_000_000,
        };
        let result = PolicyEngine::evaluate(
            &action,
            &policies,
            &[],
            &[],
            "devnet",
        );
        assert!(result.requires_approval());
    }

    #[test]
    fn no_policies_denies() {
        let action = SolanaAction::NativeTransfer {
            to: test_recipient(),
            lamports: 1,
        };
        let result = PolicyEngine::evaluate(&action, &[], &[], &[], "devnet");
        assert!(result.is_denied());
    }

    #[test]
    fn destination_override_tightens() {
        let agent_id = test_agent_id();
        let recipient = test_recipient();
        let overrides = vec![DestinationOverride {
            recipient: recipient.clone(),
            asset: AssetId::NativeSol,
            per_tx_max: Some(100_000_000), // 0.1 SOL override
            daily_max: None,
            weekly_max: None,
        }];

        let action = SolanaAction::NativeTransfer {
            to: recipient,
            lamports: 200_000_000, // 0.2 SOL — within global but exceeds override
        };
        let result = PolicyEngine::evaluate(
            &action,
            &sol_policies(agent_id),
            &[],
            &overrides,
            "devnet",
        );
        assert!(result.is_denied());
    }

    #[test]
    fn daily_tx_count_limit() {
        let agent_id = test_agent_id();
        let mut policies = sol_policies(agent_id);
        policies.push(SpendingPolicy::new(
            agent_id,
            PolicyType::DailyMaxTxCount { max_count: 3 },
            None,
        ));

        let action = SolanaAction::NativeTransfer {
            to: test_recipient(),
            lamports: 100_000,
        };

        // 3 previous spends
        let history: Vec<SpendEvent> = (0..3)
            .map(|_| {
                SpendEvent::new(
                    agent_id,
                    AssetId::NativeSol,
                    100_000,
                    Some(test_recipient()),
                    "devnet".to_string(),
                    action.clone(),
                )
            })
            .collect();

        // 4th should be denied
        let result = PolicyEngine::evaluate(
            &action,
            &policies,
            &history,
            &[],
            "devnet",
        );
        assert!(result.is_denied());
    }
}
