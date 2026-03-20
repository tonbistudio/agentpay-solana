use serde::{Deserialize, Serialize};

use crate::error::DomainError;

/// An Ed25519 signature produced by the vault signer.
///
/// Simpler than EVM's ECDSA DER + r/s/v — just 64 raw bytes.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultSignature {
    /// The 64-byte Ed25519 signature.
    #[serde(with = "base64_bytes")]
    pub bytes: [u8; 64],
    /// The Solana transaction signature (Base58), set after broadcast.
    pub tx_signature: Option<String>,
}

impl VaultSignature {
    pub fn from_bytes(bytes: [u8; 64]) -> Self {
        Self {
            bytes,
            tx_signature: None,
        }
    }

    pub fn from_slice(slice: &[u8]) -> Result<Self, DomainError> {
        if slice.len() != 64 {
            return Err(DomainError::InvalidSignature(format!(
                "expected 64 bytes, got {}",
                slice.len()
            )));
        }
        let mut bytes = [0u8; 64];
        bytes.copy_from_slice(slice);
        Ok(Self {
            bytes,
            tx_signature: None,
        })
    }

    pub fn with_tx_signature(mut self, sig: String) -> Self {
        self.tx_signature = Some(sig);
        self
    }
}

/// Serde helper for [u8; 64] as base64.
mod base64_bytes {
    use serde::{self, Deserialize, Deserializer, Serializer};

    pub fn serialize<S>(bytes: &[u8; 64], serializer: S) -> Result<S::Ok, S::Error>
    where
        S: Serializer,
    {
        use serde::Serialize;
        let encoded = bs58::encode(bytes).into_string();
        encoded.serialize(serializer)
    }

    pub fn deserialize<'de, D>(deserializer: D) -> Result<[u8; 64], D::Error>
    where
        D: Deserializer<'de>,
    {
        let s = String::deserialize(deserializer)?;
        let bytes = bs58::decode(&s)
            .into_vec()
            .map_err(serde::de::Error::custom)?;
        if bytes.len() != 64 {
            return Err(serde::de::Error::custom(format!(
                "expected 64 bytes, got {}",
                bytes.len()
            )));
        }
        let mut arr = [0u8; 64];
        arr.copy_from_slice(&bytes);
        Ok(arr)
    }
}
