use ed25519_dalek::{Signer, SigningKey, VerifyingKey};
use rand::rngs::OsRng;
use zeroize::Zeroizing;

use vault_domain::{SolanaAddress, VaultSignature};

use crate::backend::{SignerError, VaultSignerBackend};

/// Software-only Ed25519 signer.
///
/// Keys are held in memory. `SigningKey` from ed25519-dalek zeroizes its
/// secret material on drop internally. Persistence (encryption) is handled
/// by vault-daemon, not here.
pub struct SoftwareSignerBackend {
    signing_key: Option<SigningKey>,
}

impl SoftwareSignerBackend {
    pub fn new() -> Self {
        Self { signing_key: None }
    }

    /// Create with an existing signing key.
    pub fn from_signing_key(key: SigningKey) -> Self {
        Self {
            signing_key: Some(key),
        }
    }

    fn key(&self) -> Result<&SigningKey, SignerError> {
        self.signing_key
            .as_ref()
            .ok_or(SignerError::NoKeyLoaded)
    }
}

impl Default for SoftwareSignerBackend {
    fn default() -> Self {
        Self::new()
    }
}

impl VaultSignerBackend for SoftwareSignerBackend {
    fn generate(&mut self) -> Result<SolanaAddress, SignerError> {
        let signing_key = SigningKey::generate(&mut OsRng);
        let verifying_key = signing_key.verifying_key();
        let address = SolanaAddress::from_bytes(&verifying_key.to_bytes());
        self.signing_key = Some(signing_key);
        Ok(address)
    }

    fn sign(&self, message: &[u8]) -> Result<VaultSignature, SignerError> {
        let key = self.key()?;
        let signature = key
            .try_sign(message)
            .map_err(|e| SignerError::SigningFailed(e.to_string()))?;
        Ok(VaultSignature::from_bytes(signature.to_bytes()))
    }

    fn public_address(&self) -> Result<SolanaAddress, SignerError> {
        let key = self.key()?;
        let verifying_key = key.verifying_key();
        Ok(SolanaAddress::from_bytes(&verifying_key.to_bytes()))
    }

    fn export_secret(&self) -> Result<Zeroizing<Vec<u8>>, SignerError> {
        let key = self.key()?;
        Ok(Zeroizing::new(key.to_bytes().to_vec()))
    }

    fn import_secret(&mut self, secret: &[u8]) -> Result<SolanaAddress, SignerError> {
        if secret.len() != 32 {
            return Err(SignerError::InvalidKeyMaterial(format!(
                "expected 32 bytes, got {}",
                secret.len()
            )));
        }
        let mut bytes = [0u8; 32];
        bytes.copy_from_slice(secret);
        let signing_key = SigningKey::from_bytes(&bytes);
        let verifying_key: VerifyingKey = signing_key.verifying_key();
        let address = SolanaAddress::from_bytes(&verifying_key.to_bytes());
        self.signing_key = Some(signing_key);
        // Zero the local copy
        bytes.fill(0);
        Ok(address)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::Verifier;

    #[test]
    fn generate_and_sign() {
        let mut signer = SoftwareSignerBackend::new();
        let address = signer.generate().unwrap();
        assert!(!address.as_str().is_empty());

        let message = b"hello solana";
        let sig = signer.sign(message).unwrap();
        assert_eq!(sig.bytes.len(), 64);

        // Verify the signature
        let pubkey_bytes = address.to_bytes();
        let verifying_key = VerifyingKey::from_bytes(&pubkey_bytes).unwrap();
        let ed_sig = ed25519_dalek::Signature::from_bytes(&sig.bytes);
        assert!(verifying_key.verify(message, &ed_sig).is_ok());
    }

    #[test]
    fn export_import_roundtrip() {
        let mut signer = SoftwareSignerBackend::new();
        let original_address = signer.generate().unwrap();

        let secret = signer.export_secret().unwrap();

        let mut signer2 = SoftwareSignerBackend::new();
        let restored_address = signer2.import_secret(&secret).unwrap();

        assert_eq!(original_address, restored_address);

        // Both should produce identical signatures
        let msg = b"test message";
        let sig1 = signer.sign(msg).unwrap();
        let sig2 = signer2.sign(msg).unwrap();
        assert_eq!(sig1.bytes, sig2.bytes);
    }

    #[test]
    fn no_key_errors() {
        let signer = SoftwareSignerBackend::new();
        assert!(signer.sign(b"test").is_err());
        assert!(signer.public_address().is_err());
        assert!(signer.export_secret().is_err());
    }

    #[test]
    fn invalid_import() {
        let mut signer = SoftwareSignerBackend::new();
        assert!(signer.import_secret(&[1, 2, 3]).is_err());
    }

    #[test]
    fn public_address_matches() {
        let mut signer = SoftwareSignerBackend::new();
        let addr1 = signer.generate().unwrap();
        let addr2 = signer.public_address().unwrap();
        assert_eq!(addr1, addr2);
    }
}
