use std::path::{Path, PathBuf};
use std::sync::Arc;

use anyhow::{bail, Context, Result};
use clap::Parser;
use tokio::sync::Mutex;

use vault_daemon::{DaemonConfig, InMemoryDaemon};
use vault_daemon::sign::SignResult;
use vault_transport_unix::protocol::{DaemonRequest, DaemonResponse};

#[derive(Parser)]
#[command(name = "solpay-daemon", version, about = "AgentPay Solana vault daemon")]
struct Cli {
    /// Path to the vault state file.
    #[arg(
        long,
        env = "SOLPAY_STATE_FILE",
        value_name = "PATH",
        help = "Encrypted vault state file (default: ~/.solpay/vault.enc)"
    )]
    state_path: Option<String>,

    /// Path to the Unix domain socket.
    #[arg(
        long,
        env = "SOLPAY_DAEMON_SOCKET",
        value_name = "PATH",
        help = "Daemon unix socket path (default: ~/.solpay/daemon.sock)"
    )]
    socket_path: Option<String>,

    /// Path to the PID file.
    #[arg(
        long,
        env = "SOLPAY_PID_FILE",
        value_name = "PATH",
        help = "PID file path (default: ~/.solpay/daemon.pid)"
    )]
    pid_file: Option<String>,

    /// Read vault password from stdin (trailing newlines are trimmed).
    #[arg(long, default_value_t = false)]
    vault_password_stdin: bool,

    /// Do not prompt for password; require --vault-password-stdin.
    #[arg(long, default_value_t = false)]
    non_interactive: bool,

    /// Run in foreground (don't daemonize).
    #[arg(long)]
    foreground: bool,

    /// Verbose logging.
    #[arg(short, long)]
    verbose: bool,

    /// Log file path (in addition to stderr).
    #[arg(
        long,
        env = "SOLPAY_LOG_FILE",
        value_name = "PATH",
        help = "Write logs to file"
    )]
    log_file: Option<String>,
}

/// Expand a leading `~` to the user's home directory.
fn expand_tilde(path: &str) -> String {
    if let Some(rest) = path.strip_prefix("~/") {
        let home = std::env::var("HOME")
            .or_else(|_| std::env::var("USERPROFILE"))
            .unwrap_or_else(|_| ".".to_string());
        format!("{home}/{rest}")
    } else {
        path.to_string()
    }
}

fn solpay_home_dir() -> Result<PathBuf> {
    if let Some(path) = std::env::var_os("SOLPAY_HOME") {
        let candidate = PathBuf::from(path);
        if candidate.as_os_str().is_empty() {
            bail!("SOLPAY_HOME must not be empty");
        }
        return Ok(candidate);
    }

    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .context("HOME is not set; use SOLPAY_HOME to choose config directory")?;
    Ok(PathBuf::from(home).join(".solpay"))
}

fn resolve_state_path(cli_value: Option<&str>) -> Result<String> {
    match cli_value {
        Some(path) => Ok(expand_tilde(path)),
        None => {
            let home = solpay_home_dir()?;
            Ok(home.join("vault.enc").to_string_lossy().to_string())
        }
    }
}

fn resolve_socket_path(cli_value: Option<&str>) -> Result<String> {
    match cli_value {
        Some(path) => Ok(expand_tilde(path)),
        None => {
            let home = solpay_home_dir()?;
            Ok(home.join("daemon.sock").to_string_lossy().to_string())
        }
    }
}

fn resolve_pid_path(cli_value: Option<&str>) -> Result<String> {
    match cli_value {
        Some(path) => Ok(expand_tilde(path)),
        None => {
            let home = solpay_home_dir()?;
            Ok(home.join("daemon.pid").to_string_lossy().to_string())
        }
    }
}

fn resolve_vault_password(from_stdin: bool, non_interactive: bool) -> Result<String> {
    if from_stdin {
        let mut buf = String::new();
        use std::io::Read;
        std::io::stdin()
            .read_to_string(&mut buf)
            .context("failed to read vault password from stdin")?;
        let trimmed = buf.trim_end_matches(['\r', '\n']).to_string();
        if trimmed.trim().is_empty() {
            bail!("vault password from stdin must not be empty or whitespace");
        }
        return Ok(trimmed);
    }

    if non_interactive {
        bail!("vault password required in non-interactive mode; use --vault-password-stdin");
    }

    rpassword::prompt_password("Vault password: ").context("failed to read password input")
}

/// Write the current process PID to a file. Removed on drop.
struct PidFile {
    path: PathBuf,
}

impl PidFile {
    fn create(path: &str) -> Result<Self> {
        let path = PathBuf::from(path);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)
                .with_context(|| format!("failed to create PID file directory: {}", parent.display()))?;
        }

        let pid = std::process::id();
        std::fs::write(&path, pid.to_string())
            .with_context(|| format!("failed to write PID file: {}", path.display()))?;

        tracing::info!("wrote PID {} to {}", pid, path.display());
        Ok(Self { path })
    }
}

impl Drop for PidFile {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.path);
        tracing::debug!("removed PID file {}", self.path.display());
    }
}

/// Acquire an exclusive lock on the state file to prevent multiple daemons.
#[cfg(unix)]
fn acquire_state_lock(state_path: &str) -> Result<std::fs::File> {
    let lock_path = format!("{state_path}.lock");
    if let Some(parent) = Path::new(&lock_path).parent() {
        std::fs::create_dir_all(parent)?;
    }

    let file = std::fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .open(&lock_path)
        .with_context(|| format!("failed to open state lock file: {lock_path}"))?;

    use std::os::fd::AsRawFd;
    // SAFETY: valid fd for advisory lock in-process lifetime.
    unsafe {
        if libc::flock(file.as_raw_fd(), libc::LOCK_EX | libc::LOCK_NB) != 0 {
            bail!(
                "another daemon instance appears to be running (could not lock {})",
                lock_path
            );
        }
    }

    tracing::debug!("acquired state lock: {lock_path}");
    Ok(file)
}

#[cfg(not(unix))]
fn acquire_state_lock(_state_path: &str) -> Result<()> {
    Ok(())
}

fn main() {
    let cli = Cli::parse();

    // Initialize logging
    if cli.verbose {
        tracing_subscriber::fmt()
            .with_max_level(tracing::Level::DEBUG)
            .init();
    } else {
        tracing_subscriber::fmt()
            .with_max_level(tracing::Level::INFO)
            .init();
    }

    if let Err(e) = run(cli) {
        eprintln!("fatal: {e}");
        std::process::exit(1);
    }
}

fn run(cli: Cli) -> Result<()> {
    let state_path = resolve_state_path(cli.state_path.as_deref())?;
    let socket_path = resolve_socket_path(cli.socket_path.as_deref())?;
    let pid_path = resolve_pid_path(cli.pid_file.as_deref())?;

    // Ensure parent directories exist
    for path in [&state_path, &socket_path] {
        if let Some(parent) = Path::new(path).parent() {
            std::fs::create_dir_all(parent)
                .with_context(|| format!("failed to create directory for {path}"))?;
        }
    }

    // Acquire exclusive lock on state file
    let _state_lock = acquire_state_lock(&state_path)?;

    // Write PID file
    let _pid_file = PidFile::create(&pid_path)?;

    tracing::info!(
        "solpay-daemon starting (state: {}, socket: {})",
        state_path,
        socket_path
    );

    // Build daemon config
    let config = DaemonConfig {
        state_path: state_path.clone(),
        socket_path: socket_path.clone(),
        ..DaemonConfig::default()
    };

    let mut daemon = InMemoryDaemon::new(config);

    // If a state file already exists, authenticate
    if Path::new(&state_path).exists() {
        tracing::info!("existing vault state found, authentication required");
        let password = resolve_vault_password(cli.vault_password_stdin, cli.non_interactive)?;
        match daemon.authenticate(password.as_bytes()) {
            Ok(session) => {
                tracing::info!(
                    "authenticated successfully (session expires at {})",
                    session.expires_at
                );
            }
            Err(e) => {
                bail!("authentication failed: {e}");
            }
        }
    } else {
        tracing::info!("no existing vault state -- daemon will await Setup request");
    }

    let daemon = Arc::new(Mutex::new(daemon));

    // Start the tokio runtime and serve
    let rt = tokio::runtime::Runtime::new().context("failed to create tokio runtime")?;
    rt.block_on(async {
        let daemon = Arc::clone(&daemon);
        let state_path_clone = state_path.clone();

        // Set up signal handler for graceful shutdown
        let shutdown = async {
            #[cfg(unix)]
            {
                use tokio::signal::unix::{signal, SignalKind};
                let mut sigterm =
                    signal(SignalKind::terminate()).expect("failed to register SIGTERM handler");
                let mut sigint =
                    signal(SignalKind::interrupt()).expect("failed to register SIGINT handler");
                tokio::select! {
                    _ = sigterm.recv() => {
                        tracing::info!("received SIGTERM, shutting down");
                    }
                    _ = sigint.recv() => {
                        tracing::info!("received SIGINT, shutting down");
                    }
                }
            }
            #[cfg(not(unix))]
            {
                let _ = tokio::signal::ctrl_c().await;
                tracing::info!("received Ctrl+C, shutting down");
            }
        };

        // Spawn the server
        let mut server_handle = tokio::spawn({
            let daemon = Arc::clone(&daemon);
            let socket_path = socket_path.clone();
            async move {
                vault_transport_unix::server::serve(&socket_path, move |request| {
                    let daemon = Arc::clone(&daemon);
                    let state_path = state_path_clone.clone();
                    async move { handle_request(daemon, &state_path, request).await }
                })
                .await
                .map_err(|e| e.to_string())
            }
        });

        tracing::info!("daemon listening on {socket_path}");
        eprintln!("==> daemon listening on {socket_path}");
        eprintln!("==> press Ctrl+C to stop");

        // Wait for either shutdown signal or server error
        tokio::select! {
            _ = shutdown => {
                tracing::info!("initiating graceful shutdown");
            }
            result = &mut server_handle => {
                match result {
                    Ok(Ok(())) => tracing::info!("server exited normally"),
                    Ok(Err(e)) => {
                        eprintln!("daemon server error: {e}");
                        std::process::exit(1);
                    }
                    Err(e) => {
                        if !e.is_cancelled() {
                            eprintln!("daemon task panicked: {e}");
                            std::process::exit(1);
                        }
                    }
                }
            }
        }
        server_handle.abort();

        // Clean up socket file
        let _ = std::fs::remove_file(&socket_path);
        tracing::info!("daemon shut down cleanly");
    });

    Ok(())
}

async fn handle_request(
    daemon: Arc<Mutex<InMemoryDaemon>>,
    state_path: &str,
    request: DaemonRequest,
) -> DaemonResponse {
    let mut daemon = daemon.lock().await;

    match request {
        DaemonRequest::Authenticate { password } => {
            match daemon.authenticate(password.as_bytes()) {
                Ok(session) => DaemonResponse::ok(serde_json::json!({
                    "session_token": session.token,
                    "expires_at": session.expires_at.to_string(),
                })),
                Err(e) => DaemonResponse::error(e.to_string()),
            }
        }

        DaemonRequest::Setup { password, label } => {
            match daemon.setup(password.as_bytes(), label) {
                Ok(vault_key) => DaemonResponse::ok(serde_json::json!({
                    "vault_key_id": vault_key.id.to_string(),
                    "address": vault_key.address.as_str(),
                })),
                Err(e) => DaemonResponse::error(e.to_string()),
            }
        }

        DaemonRequest::CreateAgent { session_token, label } => {
            if !daemon.validate_admin_token(&session_token) {
                return DaemonResponse::error("not authenticated");
            }
            match daemon.create_agent(label) {
                Ok(agent) => DaemonResponse::ok(serde_json::json!({
                    "agent_key_id": agent.id.to_string(),
                    "label": agent.label,
                })),
                Err(e) => DaemonResponse::error(e.to_string()),
            }
        }

        DaemonRequest::AddPolicy {
            session_token,
            agent_key_id,
            policy_type,
            cluster,
        } => {
            if !daemon.validate_admin_token(&session_token) {
                return DaemonResponse::error("not authenticated");
            }
            match daemon.add_policy(agent_key_id, policy_type, cluster) {
                Ok(policy) => DaemonResponse::ok(serde_json::json!({
                    "policy_id": policy.id.to_string(),
                })),
                Err(e) => DaemonResponse::error(e.to_string()),
            }
        }

        DaemonRequest::RemovePolicy { session_token, policy_id } => {
            if !daemon.validate_admin_token(&session_token) {
                return DaemonResponse::error("not authenticated");
            }
            match daemon.remove_policy(policy_id) {
                Ok(()) => DaemonResponse::ok(serde_json::json!({ "removed": true })),
                Err(e) => DaemonResponse::error(e.to_string()),
            }
        }

        DaemonRequest::ListPendingApprovals { session_token } => {
            if !daemon.validate_admin_token(&session_token) {
                return DaemonResponse::error("not authenticated");
            }
            let approvals: Vec<_> = daemon
                .list_pending_approvals()
                .into_iter()
                .map(|a| {
                    serde_json::json!({
                        "id": a.id.to_string(),
                        "agent_key_id": a.agent_key_id.to_string(),
                        "description": a.description,
                        "amount": a.amount.to_string(),
                        "cluster": a.cluster,
                        "created_at": a.created_at.to_string(),
                    })
                })
                .collect();
            DaemonResponse::ok(serde_json::json!({ "approvals": approvals }))
        }

        DaemonRequest::Approve { session_token, approval_id } => {
            if !daemon.validate_admin_token(&session_token) {
                return DaemonResponse::error("not authenticated");
            }
            match daemon.approve(approval_id) {
                Ok(()) => DaemonResponse::ok(serde_json::json!({ "approved": true })),
                Err(e) => DaemonResponse::error(e.to_string()),
            }
        }

        DaemonRequest::Reject { session_token, approval_id } => {
            if !daemon.validate_admin_token(&session_token) {
                return DaemonResponse::error("not authenticated");
            }
            match daemon.reject(approval_id) {
                Ok(()) => DaemonResponse::ok(serde_json::json!({ "rejected": true })),
                Err(e) => DaemonResponse::error(e.to_string()),
            }
        }

        DaemonRequest::ExportBackup { session_token } => {
            if !daemon.validate_admin_token(&session_token) {
                return DaemonResponse::error("not authenticated");
            }
            match std::fs::read(state_path) {
                Ok(data) => {
                    let encoded = bs58::encode(&data).into_string();
                    DaemonResponse::ok(serde_json::json!({
                        "backup": encoded,
                        "encoding": "bs58",
                        "note": "encrypted with vault password",
                    }))
                }
                Err(e) => DaemonResponse::error(format!("failed to read state file: {e}")),
            }
        }

        DaemonRequest::WalletInfo => match daemon.wallet_address() {
            Ok(address) => {
                let vault_keys = daemon.vault_keys();
                let agents = daemon.agent_keys();
                DaemonResponse::ok(serde_json::json!({
                    "address": address.as_str(),
                    "vault_keys": vault_keys.len(),
                    "agent_keys": agents.len(),
                }))
            }
            Err(e) => DaemonResponse::error(e.to_string()),
        },

        DaemonRequest::Status => {
            let initialized = !daemon.vault_keys().is_empty();
            let authenticated = daemon.is_admin_authenticated();
            let agent_count = daemon.agent_keys().len();
            let policy_count = daemon.policies().len();
            let pending_approvals = daemon.list_pending_approvals().len();
            DaemonResponse::ok(serde_json::json!({
                "initialized": initialized,
                "authenticated": authenticated,
                "agent_count": agent_count,
                "policy_count": policy_count,
                "pending_approvals": pending_approvals,
            }))
        }

        DaemonRequest::IssueLease { agent_key_id } => match daemon.issue_lease(agent_key_id) {
            Ok(lease) => DaemonResponse::ok(serde_json::json!({
                "lease_token": lease.token,
                "expires_at": lease.expires_at.to_string(),
            })),
            Err(e) => DaemonResponse::error(e.to_string()),
        },

        DaemonRequest::SignForAgent {
            lease_token,
            agent_key_id,
            action,
            message,
            cluster,
        } => {
            // Validate the lease
            match daemon.validate_agent_lease(&lease_token) {
                Some(lease) if lease.agent_key_id == agent_key_id => {}
                Some(_) => return DaemonResponse::error("lease does not match agent_key_id"),
                None => return DaemonResponse::error("invalid or expired lease"),
            }

            match daemon.sign_for_agent(agent_key_id, &action, &message, &cluster) {
                SignResult::Signed {
                    signature,
                    evaluation,
                    spend_event,
                } => DaemonResponse::ok(serde_json::json!({
                    "status": "signed",
                    "signature": bs58::encode(&signature.bytes).into_string(),
                    "decision": format!("{:?}", evaluation.decision),
                    "spend_event_id": spend_event.id.to_string(),
                })),
                SignResult::ManualApprovalRequired {
                    approval_id,
                    evaluation,
                } => DaemonResponse::ok(serde_json::json!({
                    "status": "manual_approval_required",
                    "approval_id": approval_id.to_string(),
                    "decision": format!("{:?}", evaluation.decision),
                })),
                SignResult::Denied { evaluation } => DaemonResponse::ok(serde_json::json!({
                    "status": "denied",
                    "decision": format!("{:?}", evaluation.decision),
                    "reasons": evaluation.checks.iter()
                        .filter(|c| !c.passed)
                        .map(|c| c.detail.clone())
                        .collect::<Vec<_>>(),
                })),
                SignResult::Error(msg) => DaemonResponse::error(msg),
            }
        }
    }
}
