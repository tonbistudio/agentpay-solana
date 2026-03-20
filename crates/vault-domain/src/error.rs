use thiserror::Error;

#[derive(Debug, Error)]
pub enum DomainError {
    #[error("invalid Solana address: {0}")]
    InvalidAddress(String),

    #[error("invalid asset ID: {0}")]
    InvalidAssetId(String),

    #[error("invalid signature: {0}")]
    InvalidSignature(String),

    #[error("serialization error: {0}")]
    Serialization(String),

    #[error("key error: {0}")]
    KeyError(String),

    #[error("policy error: {0}")]
    PolicyError(String),

    #[error("lease expired")]
    LeaseExpired,

    #[error("unauthorized: {0}")]
    Unauthorized(String),

    #[error("{0}")]
    Other(String),
}
