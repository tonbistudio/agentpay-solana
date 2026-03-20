use serde::{Deserialize, Serialize};

use crate::address::SolanaAddress;
use crate::asset::AssetId;

/// Actions an agent can request the vault to sign.
///
/// Replaces the EVM `AgentAction` (7 variants) with Solana-specific actions.
/// Removed: Approve, Permit2Permit, Eip3009Transfer* (no Solana equivalent).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum SolanaAction {
    /// Transfer native SOL.
    NativeTransfer {
        to: SolanaAddress,
        /// Amount in lamports.
        lamports: u64,
    },

    /// Transfer an SPL token.
    SplTransfer {
        /// Mint address of the SPL token.
        mint: SolanaAddress,
        /// Recipient wallet address (not ATA — ATA is derived).
        to: SolanaAddress,
        /// Amount in token base units.
        amount: u64,
        /// Token decimals (for policy evaluation in human-readable units).
        decimals: u8,
        /// Whether to auto-create the recipient's ATA if missing.
        create_ata: bool,
    },

    /// Broadcast a pre-built transaction (daemon signs the message bytes).
    BroadcastTx {
        /// Serialized transaction message bytes.
        serialized_message: Vec<u8>,
        /// Target cluster ("mainnet" or "devnet").
        cluster: String,
        /// Optional human-readable description for audit log.
        description: Option<String>,
    },
}

impl SolanaAction {
    /// Extract the asset being spent, if any.
    pub fn asset_id(&self) -> Option<AssetId> {
        match self {
            SolanaAction::NativeTransfer { .. } => Some(AssetId::NativeSol),
            SolanaAction::SplTransfer { mint, .. } => {
                Some(AssetId::SplToken(mint.clone()))
            }
            SolanaAction::BroadcastTx { .. } => None,
        }
    }

    /// The spend amount in base units (lamports or token smallest unit).
    pub fn spend_amount(&self) -> u64 {
        match self {
            SolanaAction::NativeTransfer { lamports, .. } => *lamports,
            SolanaAction::SplTransfer { amount, .. } => *amount,
            SolanaAction::BroadcastTx { .. } => 0,
        }
    }

    /// The spend amount as u128 (for policy evaluation, matching EVM's u128 convention).
    pub fn spend_amount_u128(&self) -> u128 {
        self.spend_amount() as u128
    }

    /// Recipient address, if applicable.
    pub fn recipient(&self) -> Option<&SolanaAddress> {
        match self {
            SolanaAction::NativeTransfer { to, .. } => Some(to),
            SolanaAction::SplTransfer { to, .. } => Some(to),
            SolanaAction::BroadcastTx { .. } => None,
        }
    }

    /// Human-readable description of this action.
    pub fn describe(&self) -> String {
        match self {
            SolanaAction::NativeTransfer { to, lamports } => {
                let sol = *lamports as f64 / 1_000_000_000.0;
                format!("Transfer {sol:.9} SOL to {to}")
            }
            SolanaAction::SplTransfer {
                mint,
                to,
                amount,
                decimals,
                ..
            } => {
                let human = *amount as f64 / 10f64.powi(*decimals as i32);
                let asset = AssetId::SplToken(mint.clone());
                format!("Transfer {human} {asset} to {to}")
            }
            SolanaAction::BroadcastTx {
                cluster,
                description,
                ..
            } => {
                let desc = description
                    .as_deref()
                    .unwrap_or("raw transaction");
                format!("Broadcast {desc} on {cluster}")
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn native_transfer_asset() {
        let action = SolanaAction::NativeTransfer {
            to: SolanaAddress::new("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v").unwrap(),
            lamports: 1_000_000_000,
        };
        assert_eq!(action.asset_id(), Some(AssetId::NativeSol));
        assert_eq!(action.spend_amount(), 1_000_000_000);
    }

    #[test]
    fn spl_transfer_asset() {
        let mint = SolanaAddress::new("USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB").unwrap();
        let action = SolanaAction::SplTransfer {
            mint: mint.clone(),
            to: SolanaAddress::new("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v").unwrap(),
            amount: 10_000_000,
            decimals: 6,
            create_ata: true,
        };
        assert_eq!(action.asset_id(), Some(AssetId::SplToken(mint)));
        assert_eq!(action.spend_amount(), 10_000_000);
    }

    #[test]
    fn broadcast_no_asset() {
        let action = SolanaAction::BroadcastTx {
            serialized_message: vec![1, 2, 3],
            cluster: "devnet".to_string(),
            description: None,
        };
        assert_eq!(action.asset_id(), None);
        assert_eq!(action.spend_amount(), 0);
    }
}
