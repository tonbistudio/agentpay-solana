use serde::{Deserialize, Serialize};
use std::fmt;

use crate::address::SolanaAddress;

/// Identifies an asset on Solana.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum AssetId {
    /// Native SOL (lamports).
    NativeSol,
    /// An SPL token identified by its mint address.
    SplToken(SolanaAddress),
}

impl AssetId {
    /// Human-readable label for known tokens; falls back to mint address.
    pub fn label(&self) -> String {
        match self {
            AssetId::NativeSol => "SOL".to_string(),
            AssetId::SplToken(mint) => {
                let s = mint.as_str();
                match s {
                    "USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB" => "USD1".to_string(),
                    "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" => "USDC".to_string(),
                    "GMvCfcZg8YvkkQmwDaAzCtHDrrEtgE74nQpQ7xNabonk" => "1".to_string(),
                    _ => s.to_string(),
                }
            }
        }
    }

    /// Decimals for known built-in tokens. Returns None for unknown SPL tokens.
    pub fn builtin_decimals(&self) -> Option<u8> {
        match self {
            AssetId::NativeSol => Some(9),
            AssetId::SplToken(mint) => match mint.as_str() {
                "USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB" => Some(6),
                "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" => Some(6),
                "GMvCfcZg8YvkkQmwDaAzCtHDrrEtgE74nQpQ7xNabonk" => Some(6),
                _ => None,
            },
        }
    }
}

impl fmt::Display for AssetId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.label())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn native_sol_label() {
        assert_eq!(AssetId::NativeSol.label(), "SOL");
        assert_eq!(AssetId::NativeSol.builtin_decimals(), Some(9));
    }

    #[test]
    fn known_spl_tokens() {
        let usd1 = AssetId::SplToken(
            SolanaAddress::new("USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB").unwrap(),
        );
        assert_eq!(usd1.label(), "USD1");
        assert_eq!(usd1.builtin_decimals(), Some(6));

        let usdc = AssetId::SplToken(
            SolanaAddress::new("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v").unwrap(),
        );
        assert_eq!(usdc.label(), "USDC");
    }
}
