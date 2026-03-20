use serde::{Deserialize, Serialize};
use std::fmt;
use std::str::FromStr;

use crate::error::DomainError;

/// A validated Solana address (Base58-encoded Ed25519 public key, 32 bytes).
#[derive(Clone, PartialEq, Eq, Hash, Serialize)]
pub struct SolanaAddress(String);

impl<'de> Deserialize<'de> for SolanaAddress {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: serde::Deserializer<'de>,
    {
        let s = String::deserialize(deserializer)?;
        SolanaAddress::new(&s).map_err(serde::de::Error::custom)
    }
}

impl SolanaAddress {
    /// Validate and create a new SolanaAddress from a Base58 string.
    pub fn new(s: &str) -> Result<Self, DomainError> {
        let bytes = bs58::decode(s)
            .into_vec()
            .map_err(|_| DomainError::InvalidAddress(s.to_string()))?;
        if bytes.len() != 32 {
            return Err(DomainError::InvalidAddress(format!(
                "expected 32 bytes, got {}",
                bytes.len()
            )));
        }
        Ok(Self(s.to_string()))
    }

    /// Create from raw 32-byte public key.
    pub fn from_bytes(bytes: &[u8; 32]) -> Self {
        Self(bs58::encode(bytes).into_string())
    }

    /// Return the Base58 string representation.
    pub fn as_str(&self) -> &str {
        &self.0
    }

    /// Decode to raw 32-byte public key.
    pub fn to_bytes(&self) -> [u8; 32] {
        let bytes = bs58::decode(&self.0).into_vec().expect("already validated");
        let mut arr = [0u8; 32];
        arr.copy_from_slice(&bytes);
        arr
    }
}

impl fmt::Display for SolanaAddress {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl fmt::Debug for SolanaAddress {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "SolanaAddress({})", &self.0)
    }
}

impl FromStr for SolanaAddress {
    type Err = DomainError;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        Self::new(s)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn valid_address() {
        // A known valid Solana address (USDC mint)
        let addr = SolanaAddress::new("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v").unwrap();
        assert_eq!(addr.as_str(), "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
    }

    #[test]
    fn roundtrip_bytes() {
        let addr = SolanaAddress::new("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v").unwrap();
        let bytes = addr.to_bytes();
        let addr2 = SolanaAddress::from_bytes(&bytes);
        assert_eq!(addr, addr2);
    }

    #[test]
    fn invalid_base58() {
        assert!(SolanaAddress::new("not-valid-base58!!!").is_err());
    }

    #[test]
    fn wrong_length() {
        // Too short
        assert!(SolanaAddress::new("1").is_err());
    }

    #[test]
    fn serde_roundtrip() {
        let addr = SolanaAddress::new("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v").unwrap();
        let json = serde_json::to_string(&addr).unwrap();
        let addr2: SolanaAddress = serde_json::from_str(&json).unwrap();
        assert_eq!(addr, addr2);
    }
}
