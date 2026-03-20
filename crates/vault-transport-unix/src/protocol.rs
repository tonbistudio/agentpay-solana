use serde::{Deserialize, Serialize};
use uuid::Uuid;
use vault_domain::{SolanaAction, policy::PolicyType};

/// Requests from CLI/agent to the daemon over Unix socket.
///
/// Length-prefixed JSON framing: 4-byte big-endian length + JSON payload.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum DaemonRequest {
    // --- Admin ---
    Authenticate { password: String },
    Setup { password: String, label: Option<String> },
    CreateAgent { session_token: String, label: String },
    AddPolicy {
        session_token: String,
        agent_key_id: Uuid,
        policy_type: PolicyType,
        cluster: Option<String>,
    },
    RemovePolicy { session_token: String, policy_id: Uuid },
    ListPendingApprovals { session_token: String },
    Approve { session_token: String, approval_id: Uuid },
    Reject { session_token: String, approval_id: Uuid },
    ExportBackup { session_token: String },
    WalletInfo,
    Status,

    // --- Agent ---
    IssueLease { agent_key_id: Uuid },
    SignForAgent {
        lease_token: String,
        agent_key_id: Uuid,
        action: SolanaAction,
        #[serde(with = "base64_vec")]
        message: Vec<u8>,
        cluster: String,
    },
}

/// Responses from the daemon.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum DaemonResponse {
    Ok { data: serde_json::Value },
    Error { message: String },
}

impl DaemonResponse {
    pub fn ok(data: impl Serialize) -> Self {
        Self::Ok {
            data: serde_json::to_value(data).unwrap_or(serde_json::Value::Null),
        }
    }

    pub fn error(message: impl Into<String>) -> Self {
        Self::Error {
            message: message.into(),
        }
    }

    pub fn is_ok(&self) -> bool {
        matches!(self, Self::Ok { .. })
    }
}

/// Encode a message as length-prefixed JSON.
pub fn encode_message(msg: &impl Serialize) -> Result<Vec<u8>, serde_json::Error> {
    let json = serde_json::to_vec(msg)?;
    let len = (json.len() as u32).to_be_bytes();
    let mut buf = Vec::with_capacity(4 + json.len());
    buf.extend_from_slice(&len);
    buf.extend_from_slice(&json);
    Ok(buf)
}

/// Maximum allowed message size (16 MiB).
const MAX_MESSAGE_SIZE: usize = 16_777_216;

/// Decode a length-prefixed JSON message. Returns (message, bytes_consumed).
pub fn decode_message<T: for<'de> Deserialize<'de>>(
    buf: &[u8],
) -> Result<Option<(T, usize)>, DecodeError> {
    if buf.len() < 4 {
        return Ok(None);
    }
    let len = u32::from_be_bytes([buf[0], buf[1], buf[2], buf[3]]) as usize;
    if len > MAX_MESSAGE_SIZE {
        return Err(DecodeError::MessageTooLarge(len));
    }
    if buf.len() < 4 + len {
        return Ok(None);
    }
    let msg: T = serde_json::from_slice(&buf[4..4 + len])?;
    Ok(Some((msg, 4 + len)))
}

/// Errors from decoding messages.
#[derive(Debug, thiserror::Error)]
pub enum DecodeError {
    #[error("message too large: {0} bytes (max {MAX_MESSAGE_SIZE})")]
    MessageTooLarge(usize),
    #[error("json error: {0}")]
    JsonError(#[from] serde_json::Error),
}

mod base64_vec {
    use serde::{self, Deserialize, Deserializer, Serializer};

    pub fn serialize<S>(bytes: &Vec<u8>, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: Serializer,
    {
        use serde::Serialize;
        let encoded = bs58::encode(bytes).into_string();
        encoded.serialize(serializer)
    }

    pub fn deserialize<'de, D>(deserializer: D) -> Result<Vec<u8>, D::Error>
    where
        D: Deserializer<'de>,
    {
        let s = String::deserialize(deserializer)?;
        bs58::decode(&s)
            .into_vec()
            .map_err(serde::de::Error::custom)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encode_decode_roundtrip() {
        let req = DaemonRequest::Status;
        let encoded = encode_message(&req).unwrap();
        let (decoded, consumed): (DaemonRequest, usize) =
            decode_message(&encoded).unwrap().unwrap();
        assert_eq!(consumed, encoded.len());
        assert!(matches!(decoded, DaemonRequest::Status));
    }

    #[test]
    fn partial_data_returns_none() {
        let result: Result<Option<(DaemonRequest, usize)>, _> = decode_message(&[0, 0]);
        assert!(result.unwrap().is_none());
    }

    #[test]
    fn response_ok() {
        let resp = DaemonResponse::ok("hello");
        assert!(resp.is_ok());
    }

    #[test]
    fn response_error() {
        let resp = DaemonResponse::error("something went wrong");
        assert!(!resp.is_ok());
    }
}
