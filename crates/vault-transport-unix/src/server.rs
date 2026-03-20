#[cfg(unix)]
use tokio::net::UnixListener;

#[cfg(unix)]
use crate::protocol;
use crate::protocol::{DaemonRequest, DaemonResponse};
#[cfg(unix)]
use tracing::{error, info};

/// Start the Unix socket server. Accepts connections and dispatches requests
/// to the provided handler function.
#[cfg(unix)]
pub async fn serve<F, Fut>(
    socket_path: &str,
    handler: F,
) -> Result<(), Box<dyn std::error::Error>>
where
    F: Fn(DaemonRequest) -> Fut + Send + Sync + 'static,
    Fut: std::future::Future<Output = DaemonResponse> + Send,
{
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    // Remove stale socket file
    let _ = std::fs::remove_file(socket_path);

    // Ensure parent directory exists
    if let Some(parent) = std::path::Path::new(socket_path).parent() {
        std::fs::create_dir_all(parent)?;
    }

    let listener = UnixListener::bind(socket_path)?;
    info!("daemon listening on {socket_path}");

    // Set restrictive permissions (owner-only)
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(socket_path, std::fs::Permissions::from_mode(0o600))?;
    }

    let handler = std::sync::Arc::new(handler);

    loop {
        let (stream, _addr) = listener.accept().await?;
        let handler = handler.clone();

        tokio::spawn(async move {
            let (mut reader, mut writer) = stream.into_split();

            let mut buf = Vec::new();
            let mut tmp = [0u8; 4096];

            loop {
                let n = match reader.read(&mut tmp).await {
                    Ok(0) => break,
                    Ok(n) => n,
                    Err(e) => {
                        error!("read error: {e}");
                        break;
                    }
                };
                buf.extend_from_slice(&tmp[..n]);

                while let Some((request, consumed)) =
                    protocol::decode_message::<DaemonRequest>(&buf).unwrap_or(None)
                {
                    buf.drain(..consumed);

                    let response = handler(request).await;
                    let encoded = match protocol::encode_message(&response) {
                        Ok(e) => e,
                        Err(e) => {
                            error!("encode error: {e}");
                            break;
                        }
                    };

                    if let Err(e) = writer.write_all(&encoded).await {
                        error!("write error: {e}");
                        break;
                    }
                }
            }
        });
    }
}

/// Placeholder for non-Unix platforms (Windows named pipes would go here).
#[cfg(not(unix))]
pub async fn serve<F, Fut>(
    _socket_path: &str,
    _handler: F,
) -> Result<(), Box<dyn std::error::Error>>
where
    F: Fn(DaemonRequest) -> Fut + Send + Sync + 'static,
    Fut: std::future::Future<Output = DaemonResponse> + Send,
{
    Err("Unix socket server not supported on this platform. Use WSL or named pipes.".into())
}
