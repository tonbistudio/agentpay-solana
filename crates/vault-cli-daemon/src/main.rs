use std::path::Path;
use std::sync::Arc;

use clap::Parser;
use tokio::sync::Mutex;

use vault_daemon::{DaemonConfig, InMemoryDaemon};
use vault_daemon::sign::SignResult;
use vault_transport_unix::protocol::{DaemonRequest, DaemonResponse};

#[derive(Parser)]
#[command(name = "solpay-daemon", version, about = "AgentPay Solana vault daemon")]
struct Cli {
    /// Path to the vault state file.
    #[arg(long, default_value = "~/.solpay/vault.enc")]
    state_path: String,

    /// Path to the Unix domain socket.
    #[arg(long, default_value = "~/.solpay/daemon.sock")]
    socket_path: String,

    /// Run in foreground (don't daemonize).
    #[arg(long)]
    foreground: bool,

    /// Verbose logging.
    #[arg(short, long)]
    verbose: bool,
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

fn main() {
    let cli = Cli::parse();

    if cli.verbose {
        tracing_subscriber::fmt()
            .with_max_level(tracing::Level::DEBUG)
            .init();
    } else {
        tracing_subscriber::fmt()
            .with_max_level(tracing::Level::INFO)
            .init();
    }

    let state_path = expand_tilde(&cli.state_path);
    let socket_path = expand_tilde(&cli.socket_path);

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

    // If a state file already exists, prompt for password and authenticate
    if Path::new(&state_path).exists() {
        tracing::info!("existing vault state found, authentication required");
        let password = rpassword::prompt_password("Vault password: ")
            .expect("failed to read password");
        match daemon.authenticate(password.as_bytes()) {
            Ok(session) => {
                tracing::info!("authenticated successfully (session expires at {})", session.expires_at);
            }
            Err(e) => {
                eprintln!("authentication failed: {e}");
                std::process::exit(1);
            }
        }
    } else {
        tracing::info!("no existing vault state — daemon will await Setup request");
    }

    let daemon = Arc::new(Mutex::new(daemon));

    // Start the tokio runtime and serve
    let rt = tokio::runtime::Runtime::new().expect("failed to create tokio runtime");
    rt.block_on(async {
        let daemon = Arc::clone(&daemon);
        let state_path = state_path.clone();
        let result = vault_transport_unix::server::serve(&socket_path, move |request| {
            let daemon = Arc::clone(&daemon);
            let state_path = state_path.clone();
            async move { handle_request(daemon, &state_path, request).await }
        })
        .await;

        match result {
            Ok(()) => tracing::info!("daemon server shut down"),
            Err(e) => {
                eprintln!("daemon server error: {e}");
                std::process::exit(1);
            }
        }
    });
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
                    "vault_key_id": vault_key.id,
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
                    "agent_key_id": agent.id,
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
                    "policy_id": policy.id,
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
            let approvals: Vec<_> = daemon.list_pending_approvals()
                .into_iter()
                .map(|a| serde_json::json!({
                    "id": a.id,
                    "agent_key_id": a.agent_key_id,
                    "description": a.description,
                    "amount": a.amount.to_string(),
                    "cluster": a.cluster,
                    "created_at": a.created_at.to_string(),
                }))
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
            // The protocol's ExportBackup doesn't include a backup password,
            // and InMemoryDaemon::export_backup requires one. The vault_password
            // field is pub(crate), so we can't call it from outside the crate.
            // Instead, return the already-encrypted state file directly. The
            // caller can decrypt it with their vault password.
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

        DaemonRequest::WalletInfo => {
            match daemon.wallet_address() {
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
            }
        }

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

        DaemonRequest::IssueLease { agent_key_id } => {
            match daemon.issue_lease(agent_key_id) {
                Ok(lease) => DaemonResponse::ok(serde_json::json!({
                    "lease_token": lease.token,
                    "expires_at": lease.expires_at.to_string(),
                })),
                Err(e) => DaemonResponse::error(e.to_string()),
            }
        }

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
                    "spend_event_id": spend_event.id,
                })),
                SignResult::ManualApprovalRequired {
                    approval_id,
                    evaluation,
                } => DaemonResponse::ok(serde_json::json!({
                    "status": "manual_approval_required",
                    "approval_id": approval_id,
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
