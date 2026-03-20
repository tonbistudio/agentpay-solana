#[cfg(unix)]
use crate::protocol;
use crate::protocol::{DaemonRequest, DaemonResponse};

/// Client for communicating with the daemon over Unix socket.
pub struct DaemonClient {
    socket_path: String,
}

impl DaemonClient {
    pub fn new(socket_path: String) -> Self {
        Self { socket_path }
    }

    /// Send a request and wait for a response.
    #[cfg(unix)]
    pub async fn request(&self, req: DaemonRequest) -> Result<DaemonResponse, ClientError> {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        use tokio::net::UnixStream;

        let mut stream = UnixStream::connect(&self.socket_path)
            .await
            .map_err(|e| ClientError::ConnectionFailed(e.to_string()))?;

        let encoded = protocol::encode_message(&req)
            .map_err(|e| ClientError::ProtocolError(e.to_string()))?;
        stream
            .write_all(&encoded)
            .await
            .map_err(|e| ClientError::IoError(e.to_string()))?;

        let mut buf = Vec::new();
        let mut tmp = [0u8; 4096];

        loop {
            let n = stream
                .read(&mut tmp)
                .await
                .map_err(|e| ClientError::IoError(e.to_string()))?;
            if n == 0 {
                return Err(ClientError::ConnectionClosed);
            }
            buf.extend_from_slice(&tmp[..n]);

            if let Some((response, _)) = protocol::decode_message::<DaemonResponse>(&buf)
                .map_err(|e| ClientError::ProtocolError(e.to_string()))?
            {
                return Ok(response);
            }
        }
    }

    /// Placeholder for non-Unix platforms.
    #[cfg(not(unix))]
    pub async fn request(&self, _req: DaemonRequest) -> Result<DaemonResponse, ClientError> {
        Err(ClientError::ConnectionFailed(
            "Unix socket client not supported on this platform".to_string(),
        ))
    }
}

#[derive(Debug, thiserror::Error)]
pub enum ClientError {
    #[error("connection failed: {0}")]
    ConnectionFailed(String),
    #[error("connection closed")]
    ConnectionClosed,
    #[error("protocol error: {0}")]
    ProtocolError(String),
    #[error("IO error: {0}")]
    IoError(String),
}
