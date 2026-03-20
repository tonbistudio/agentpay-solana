use vault_domain::{SolanaAddress, VaultSignature};

/// Trait for vault signing backends.
///
/// Only one implementation: SoftwareSignerBackend (Ed25519).
/// No SecureEnclave — macOS SE doesn't support Ed25519.
pub trait VaultSignerBackend: Send + Sync {
    /// Generate a new keypair and return the public address.
    fn generate(&mut self) -> Result<SolanaAddress, SignerError>;

    /// Sign arbitrary message bytes with the vault key.
    fn sign(&self, message: &[u8]) -> Result<VaultSignature, SignerError>;

    /// Return the public address of the current key.
    fn public_address(&self) -> Result<SolanaAddress, SignerError>;

    /// Export the secret key bytes (for backup). Caller must handle securely.
    fn export_secret(&self) -> Result<zeroize::Zeroizing<Vec<u8>>, SignerError>;

    /// Import a secret key from raw bytes (for restore).
    fn import_secret(&mut self, secret: &[u8]) -> Result<SolanaAddress, SignerError>;
}

#[derive(Debug, thiserror::Error)]
pub enum SignerError {
    #[error("no key loaded")]
    NoKeyLoaded,

    #[error("invalid key material: {0}")]
    InvalidKeyMaterial(String),

    #[error("signing failed: {0}")]
    SigningFailed(String),

    #[error("{0}")]
    Other(String),
}
