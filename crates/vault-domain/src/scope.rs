use serde::{Deserialize, Serialize};

/// Entity scope parameterized by cluster identifier.
///
/// Replaces EVM's `EntityScope<u64>` (chain IDs) with `EntityScope<String>`
/// for Solana clusters ("mainnet", "devnet").
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct EntityScope<T = String> {
    pub cluster: T,
}

impl EntityScope<String> {
    pub fn mainnet() -> Self {
        Self {
            cluster: "mainnet".to_string(),
        }
    }

    pub fn devnet() -> Self {
        Self {
            cluster: "devnet".to_string(),
        }
    }

    pub fn is_mainnet(&self) -> bool {
        self.cluster == "mainnet"
    }

    pub fn is_devnet(&self) -> bool {
        self.cluster == "devnet"
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scope_equality() {
        assert_eq!(EntityScope::mainnet(), EntityScope::mainnet());
        assert_ne!(EntityScope::mainnet(), EntityScope::devnet());
    }

    #[test]
    fn scope_checks() {
        let scope = EntityScope::mainnet();
        assert!(scope.is_mainnet());
        assert!(!scope.is_devnet());
    }
}
