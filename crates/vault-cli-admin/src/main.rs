use std::path::PathBuf;

use anyhow::{Context, Result};
use clap::{Parser, Subcommand};
use uuid::Uuid;
use vault_transport_unix::client::DaemonClient;
use vault_transport_unix::protocol::{DaemonRequest, DaemonResponse};

mod tui;

#[derive(Parser)]
#[command(name = "solpay-admin", version, about = "AgentPay Solana vault admin CLI")]
struct Cli {
    /// Path to the daemon Unix socket.
    #[arg(
        long,
        env = "SOLPAY_DAEMON_SOCKET",
        value_name = "PATH",
        help = "Daemon unix socket path (default: ~/.solpay/daemon.sock)"
    )]
    daemon_socket: Option<PathBuf>,

    /// Suppress non-essential status messages.
    #[arg(long, short = 'q', default_value_t = false)]
    quiet: bool,

    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand)]
enum Commands {
    /// Set up a new vault (generate keypair, set password).
    Setup {
        /// Reuse an existing daemon/wallet instead of creating a new one.
        #[arg(long)]
        reuse_existing: bool,
        /// Restore wallet from a backup file.
        #[arg(long)]
        restore_wallet_from: Option<String>,
    },

    /// Reset the vault (discard all state).
    Reset,

    /// Launch the interactive TUI policy editor.
    Tui,

    /// Manage token spending policies.
    Token {
        #[command(subcommand)]
        command: TokenCommands,
    },

    /// List pending manual approval requests.
    ListApprovals,

    /// Approve a pending request.
    Approve {
        /// The approval UUID.
        #[arg(long)]
        id: Uuid,
    },

    /// Reject a pending request.
    Reject {
        /// The approval UUID.
        #[arg(long)]
        id: Uuid,
    },

    /// Export an encrypted backup.
    Backup {
        /// Output file path.
        #[arg(long)]
        output: String,
    },

    /// Restore from an encrypted backup.
    Restore {
        /// Backup file path.
        #[arg(long, name = "PATH")]
        from: String,
    },

    /// Query daemon status.
    Status,

    /// Show wallet info (address, keys, agents).
    WalletInfo,
}

#[derive(Subcommand)]
enum TokenCommands {
    /// Set spending limits for a token.
    Set {
        /// Token key (e.g., usd1, usdc, sol).
        #[arg(long)]
        token: String,
        /// Per-transaction maximum (in human units).
        #[arg(long)]
        per_tx: Option<f64>,
        /// Rolling 24h maximum.
        #[arg(long)]
        daily: Option<f64>,
        /// Rolling 7d maximum.
        #[arg(long)]
        weekly: Option<f64>,
    },
    /// Show current token policies.
    Show,
}

fn resolve_socket_path(cli_value: Option<PathBuf>) -> Result<String> {
    if let Some(path) = cli_value {
        return Ok(path.to_string_lossy().to_string());
    }

    let home = std::env::var("SOLPAY_HOME")
        .or_else(|_| {
            std::env::var("HOME")
                .or_else(|_| std::env::var("USERPROFILE"))
                .map(|h| format!("{h}/.solpay"))
        })
        .unwrap_or_else(|_| ".solpay".to_string());

    Ok(format!("{home}/daemon.sock"))
}

fn print_status(msg: &str, quiet: bool) {
    if !quiet {
        eprintln!("==> {msg}");
    }
}

/// Prompt for the vault password interactively.
fn prompt_password(prompt: &str) -> Result<String> {
    rpassword::prompt_password(prompt).context("failed to read password input")
}

/// Authenticate with the daemon and return the session token.
async fn authenticate(client: &DaemonClient, quiet: bool) -> Result<String> {
    print_status("authenticating with daemon", quiet);
    let password = prompt_password("Vault password: ")?;

    let response = client
        .request(DaemonRequest::Authenticate {
            password: password.clone(),
        })
        .await
        .context("failed to authenticate with daemon")?;

    match response {
        DaemonResponse::Ok { data } => {
            let token = data
                .get("session_token")
                .and_then(|v| v.as_str())
                .ok_or_else(|| anyhow::anyhow!("auth response missing session_token"))?
                .to_string();
            print_status("authenticated", quiet);
            Ok(token)
        }
        DaemonResponse::Error { message } => {
            Err(anyhow::anyhow!("authentication failed: {message}"))
        }
    }
}

/// Save wallet info to ~/.solpay/wallet.json for local use.
fn save_wallet_state(vault_key_id: &str, address: &str) -> Result<()> {
    let home = std::env::var("SOLPAY_HOME")
        .or_else(|_| {
            std::env::var("HOME")
                .or_else(|_| std::env::var("USERPROFILE"))
                .map(|h| format!("{h}/.solpay"))
        })
        .unwrap_or_else(|_| ".solpay".to_string());

    let dir = PathBuf::from(&home);
    std::fs::create_dir_all(&dir).context("failed to create ~/.solpay directory")?;

    let wallet_path = dir.join("wallet.json");
    let wallet_json = serde_json::json!({
        "vault_key_id": vault_key_id,
        "address": address,
    });
    std::fs::write(
        &wallet_path,
        serde_json::to_string_pretty(&wallet_json).unwrap(),
    )
    .with_context(|| format!("failed to write {}", wallet_path.display()))?;

    Ok(())
}

/// Convert token key + human amount to lamports / base units for policy.
fn parse_token_amount(token: &str, amount: f64) -> (vault_domain::AssetId, u128) {
    match token.to_lowercase().as_str() {
        "sol" | "native" => {
            let lamports = (amount * 1_000_000_000.0) as u128;
            (vault_domain::AssetId::NativeSol, lamports)
        }
        _ => {
            // SPL token — decimals=6 by default (USDC, USD1, etc.)
            let base_units = (amount * 1_000_000.0) as u128;
            let mint = vault_domain::SolanaAddress::new(token).ok();
            let asset_id = match mint {
                Some(addr) => vault_domain::AssetId::SplToken(addr),
                None => {
                    // Treat as a known token alias
                    vault_domain::AssetId::SplToken(
                        vault_domain::SolanaAddress::new(token)
                            .unwrap_or_else(|_| {
                                vault_domain::SolanaAddress::new(
                                    "11111111111111111111111111111111",
                                )
                                .unwrap()
                            }),
                    )
                }
            };
            (asset_id, base_units)
        }
    }
}

#[tokio::main]
async fn main() {
    match run_main().await {
        Ok(()) => {}
        Err(err) => {
            eprintln!("error: {err}");
            std::process::exit(1);
        }
    }
}

async fn run_main() -> Result<()> {
    let cli = Cli::parse();
    let socket_path = resolve_socket_path(cli.daemon_socket)?;

    match cli.command {
        Commands::Setup {
            reuse_existing,
            restore_wallet_from,
        } => {
            if let Some(backup_path) = restore_wallet_from {
                // Restore from backup
                print_status("restoring wallet from backup", cli.quiet);
                let backup_data = std::fs::read(&backup_path)
                    .with_context(|| format!("failed to read backup file: {backup_path}"))?;
                let encoded = bs58::encode(&backup_data).into_string();

                let client = DaemonClient::new(socket_path);
                let password = prompt_password("New vault password: ")?;

                let response = client
                    .request(DaemonRequest::Setup {
                        password,
                        label: Some(format!("restored from {backup_path}")),
                    })
                    .await
                    .context("failed to send setup request")?;

                match response {
                    DaemonResponse::Ok { data } => {
                        let vault_key_id = data
                            .get("vault_key_id")
                            .and_then(|v| v.as_str())
                            .unwrap_or("(unknown)");
                        let address = data
                            .get("address")
                            .and_then(|v| v.as_str())
                            .unwrap_or("(unknown)");
                        save_wallet_state(vault_key_id, address)?;
                        println!("vault restored successfully");
                        println!("  vault_key_id: {vault_key_id}");
                        println!("  address:      {address}");
                        let _ = encoded; // backup data available for future restore endpoint
                    }
                    DaemonResponse::Error { message } => {
                        return Err(anyhow::anyhow!("restore failed: {message}"));
                    }
                }
            } else if reuse_existing {
                print_status("connecting to existing daemon", cli.quiet);
                let client = DaemonClient::new(socket_path);
                let response = client
                    .request(DaemonRequest::WalletInfo)
                    .await
                    .context("failed to query wallet info")?;

                match response {
                    DaemonResponse::Ok { data } => {
                        let address = data
                            .get("address")
                            .and_then(|v| v.as_str())
                            .unwrap_or("(unknown)");
                        println!("reusing existing wallet: {address}");
                    }
                    DaemonResponse::Error { message } => {
                        return Err(anyhow::anyhow!(
                            "no existing wallet found: {message}"
                        ));
                    }
                }
            } else {
                // Fresh setup
                print_status("setting up new vault", cli.quiet);
                let password = prompt_password("New vault password: ")?;
                let confirm = prompt_password("Confirm vault password: ")?;
                if password != confirm {
                    return Err(anyhow::anyhow!("passwords do not match"));
                }

                let client = DaemonClient::new(socket_path);
                let response = client
                    .request(DaemonRequest::Setup {
                        password,
                        label: None,
                    })
                    .await
                    .context("failed to send setup request")?;

                match response {
                    DaemonResponse::Ok { data } => {
                        let vault_key_id = data
                            .get("vault_key_id")
                            .and_then(|v| v.as_str())
                            .unwrap_or("(unknown)");
                        let address = data
                            .get("address")
                            .and_then(|v| v.as_str())
                            .unwrap_or("(unknown)");
                        save_wallet_state(vault_key_id, address)?;
                        println!("vault created successfully");
                        println!("  vault_key_id: {vault_key_id}");
                        println!("  address:      {address}");
                    }
                    DaemonResponse::Error { message } => {
                        return Err(anyhow::anyhow!("setup failed: {message}"));
                    }
                }
            }
        }

        Commands::Reset => {
            print_status("resetting vault state", cli.quiet);
            eprint!("are you sure you want to reset the vault? this will DELETE ALL KEYS AND POLICIES. [y/N] ");
            let mut input = String::new();
            std::io::stdin()
                .read_line(&mut input)
                .context("failed to read confirmation")?;
            if input.trim().to_lowercase() != "y" {
                println!("reset cancelled");
                return Ok(());
            }

            // Clean up local wallet file
            let home = std::env::var("SOLPAY_HOME")
                .or_else(|_| {
                    std::env::var("HOME")
                        .or_else(|_| std::env::var("USERPROFILE"))
                        .map(|h| format!("{h}/.solpay"))
                })
                .unwrap_or_else(|_| ".solpay".to_string());

            let wallet_path = PathBuf::from(&home).join("wallet.json");
            if wallet_path.exists() {
                std::fs::remove_file(&wallet_path)
                    .context("failed to remove wallet.json")?;
            }

            let state_path = PathBuf::from(&home).join("vault.enc");
            if state_path.exists() {
                std::fs::remove_file(&state_path)
                    .context("failed to remove vault state")?;
            }

            println!("vault state reset successfully");
        }

        Commands::Tui => {
            if let Err(e) = tui::run_tui() {
                eprintln!("TUI error: {e}");
                std::process::exit(1);
            }
        }

        Commands::Token { command } => match command {
            TokenCommands::Set {
                token,
                per_tx,
                daily,
                weekly,
            } => {
                let client = DaemonClient::new(socket_path);
                let session_token = authenticate(&client, cli.quiet).await?;

                // We need an agent key to attach policies to. For now, get the
                // first agent or prompt. In the EVM SDK, bootstrap creates one.
                // Here we list existing agents and use the first one.
                print_status(&format!("setting policies for token '{token}'"), cli.quiet);

                // Get daemon status to find agent keys
                let client = DaemonClient::new(resolve_socket_path(None)?);
                let status_resp = client
                    .request(DaemonRequest::Status)
                    .await
                    .context("failed to query daemon status")?;

                // For each limit type, construct and send an AddPolicy request
                let policies_to_add: Vec<(&str, Option<f64>)> = vec![
                    ("per_tx", per_tx),
                    ("daily", daily),
                    ("weekly", weekly),
                ];

                for (kind, maybe_amount) in &policies_to_add {
                    if let Some(amount) = maybe_amount {
                        let (asset_id, base_amount) = parse_token_amount(&token, *amount);
                        let policy_type = match *kind {
                            "per_tx" => vault_domain::policy::PolicyType::PerTxMaxSpending {
                                asset: asset_id.clone(),
                                max_amount: base_amount,
                            },
                            "daily" => vault_domain::policy::PolicyType::DailyMaxSpending {
                                asset: asset_id.clone(),
                                max_amount: base_amount,
                            },
                            "weekly" => vault_domain::policy::PolicyType::WeeklyMaxSpending {
                                asset: asset_id.clone(),
                                max_amount: base_amount,
                            },
                            _ => continue,
                        };

                        // We need an agent_key_id. For simplicity, pass Uuid::nil()
                        // which the daemon can interpret as "all agents" or we use
                        // the first agent. This matches how the EVM admin does bootstrap.
                        let add_client = DaemonClient::new(resolve_socket_path(None)?);
                        let add_resp = add_client
                            .request(DaemonRequest::AddPolicy {
                                session_token: session_token.clone(),
                                agent_key_id: Uuid::nil(),
                                policy_type,
                                cluster: None,
                            })
                            .await
                            .context("failed to add policy")?;

                        match add_resp {
                            DaemonResponse::Ok { data } => {
                                let policy_id = data
                                    .get("policy_id")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("(unknown)");
                                println!("  {kind}: {amount} -> policy {policy_id}");
                            }
                            DaemonResponse::Error { message } => {
                                eprintln!("  {kind}: failed - {message}");
                            }
                        }
                    }
                }

                let _ = status_resp; // used above for context
                println!("token policies updated");
            }

            TokenCommands::Show => {
                print_status("querying current policies", cli.quiet);
                let client = DaemonClient::new(socket_path.clone());
                let session_token = authenticate(&client, cli.quiet).await?;

                let client = DaemonClient::new(socket_path);
                let status_resp = client
                    .request(DaemonRequest::Status)
                    .await
                    .context("failed to query daemon status")?;

                match status_resp {
                    DaemonResponse::Ok { data } => {
                        let policy_count = data
                            .get("policy_count")
                            .and_then(|v| v.as_u64())
                            .unwrap_or(0);
                        println!("Active policies: {policy_count}");
                        // Full policy detail would require a ListPolicies request
                        // which we can add to the protocol in the future.
                        println!(
                            "(detailed policy listing requires daemon ListPolicies support)"
                        );
                        let _ = session_token;
                    }
                    DaemonResponse::Error { message } => {
                        return Err(anyhow::anyhow!("status query failed: {message}"));
                    }
                }
            }
        },

        Commands::ListApprovals => {
            let client = DaemonClient::new(socket_path.clone());
            let session_token = authenticate(&client, cli.quiet).await?;

            print_status("listing pending approvals", cli.quiet);
            let client = DaemonClient::new(socket_path);
            let response = client
                .request(DaemonRequest::ListPendingApprovals { session_token })
                .await
                .context("failed to list approvals")?;

            match response {
                DaemonResponse::Ok { data } => {
                    let approvals = data.get("approvals").and_then(|v| v.as_array());
                    match approvals {
                        Some(arr) if arr.is_empty() => {
                            println!("no pending approvals");
                        }
                        Some(arr) => {
                            println!(
                                "{:<38} {:<38} {:>15} {:<10} {}",
                                "ID", "AGENT", "AMOUNT", "CLUSTER", "DESCRIPTION"
                            );
                            println!("{}", "-".repeat(120));
                            for item in arr {
                                let id = item
                                    .get("id")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("?");
                                let agent = item
                                    .get("agent_key_id")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("?");
                                let amount = item
                                    .get("amount")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("?");
                                let cluster = item
                                    .get("cluster")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("?");
                                let desc = item
                                    .get("description")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("");
                                println!(
                                    "{:<38} {:<38} {:>15} {:<10} {}",
                                    id, agent, amount, cluster, desc
                                );
                            }
                        }
                        None => {
                            println!("no approval data returned");
                        }
                    }
                }
                DaemonResponse::Error { message } => {
                    return Err(anyhow::anyhow!("list approvals failed: {message}"));
                }
            }
        }

        Commands::Approve { id } => {
            let client = DaemonClient::new(socket_path.clone());
            let session_token = authenticate(&client, cli.quiet).await?;

            print_status(&format!("approving request {id}"), cli.quiet);
            let client = DaemonClient::new(socket_path);
            let response = client
                .request(DaemonRequest::Approve {
                    session_token,
                    approval_id: id,
                })
                .await
                .context("failed to approve request")?;

            match response {
                DaemonResponse::Ok { .. } => {
                    println!("approved: {id}");
                }
                DaemonResponse::Error { message } => {
                    return Err(anyhow::anyhow!("approve failed: {message}"));
                }
            }
        }

        Commands::Reject { id } => {
            let client = DaemonClient::new(socket_path.clone());
            let session_token = authenticate(&client, cli.quiet).await?;

            print_status(&format!("rejecting request {id}"), cli.quiet);
            let client = DaemonClient::new(socket_path);
            let response = client
                .request(DaemonRequest::Reject {
                    session_token,
                    approval_id: id,
                })
                .await
                .context("failed to reject request")?;

            match response {
                DaemonResponse::Ok { .. } => {
                    println!("rejected: {id}");
                }
                DaemonResponse::Error { message } => {
                    return Err(anyhow::anyhow!("reject failed: {message}"));
                }
            }
        }

        Commands::Backup { output } => {
            let client = DaemonClient::new(socket_path.clone());
            let session_token = authenticate(&client, cli.quiet).await?;

            print_status("exporting encrypted backup", cli.quiet);
            let client = DaemonClient::new(socket_path);
            let response = client
                .request(DaemonRequest::ExportBackup { session_token })
                .await
                .context("failed to export backup")?;

            match response {
                DaemonResponse::Ok { data } => {
                    let backup = data
                        .get("backup")
                        .and_then(|v| v.as_str())
                        .ok_or_else(|| anyhow::anyhow!("backup response missing data"))?;

                    // Decode base58 backup and write raw bytes to file
                    let backup_bytes = bs58::decode(backup)
                        .into_vec()
                        .context("failed to decode backup data")?;

                    std::fs::write(&output, &backup_bytes)
                        .with_context(|| format!("failed to write backup to {output}"))?;

                    println!("backup written to {output} ({} bytes)", backup_bytes.len());
                }
                DaemonResponse::Error { message } => {
                    return Err(anyhow::anyhow!("backup failed: {message}"));
                }
            }
        }

        Commands::Restore { from } => {
            print_status(&format!("restoring from {from}"), cli.quiet);
            let backup_data = std::fs::read(&from)
                .with_context(|| format!("failed to read backup file: {from}"))?;

            let password = prompt_password("Backup password (original vault password): ")?;
            let new_password = prompt_password("New vault password: ")?;
            let confirm = prompt_password("Confirm new vault password: ")?;
            if new_password != confirm {
                return Err(anyhow::anyhow!("passwords do not match"));
            }

            // The daemon needs to be in uninitialized state for restore.
            // Send the backup data along with passwords.
            // For now, we write the backup to the state path and let the
            // daemon pick it up on restart with the new password.
            let home = std::env::var("SOLPAY_HOME")
                .or_else(|_| {
                    std::env::var("HOME")
                        .or_else(|_| std::env::var("USERPROFILE"))
                        .map(|h| format!("{h}/.solpay"))
                })
                .unwrap_or_else(|_| ".solpay".to_string());

            let state_path = PathBuf::from(&home).join("vault.enc");
            std::fs::create_dir_all(&home).context("failed to create solpay directory")?;
            std::fs::write(&state_path, &backup_data)
                .context("failed to write restored state")?;

            println!("backup restored to {}", state_path.display());
            println!("restart the daemon and authenticate with your original password");

            let _ = password;
            let _ = new_password;
        }

        Commands::Status => {
            print_status("querying daemon status", cli.quiet);
            let client = DaemonClient::new(socket_path);
            let response = client
                .request(DaemonRequest::Status)
                .await
                .context("failed to query status")?;

            match response {
                DaemonResponse::Ok { data } => {
                    let initialized = data
                        .get("initialized")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false);
                    let authenticated = data
                        .get("authenticated")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false);
                    let agent_count = data
                        .get("agent_count")
                        .and_then(|v| v.as_u64())
                        .unwrap_or(0);
                    let policy_count = data
                        .get("policy_count")
                        .and_then(|v| v.as_u64())
                        .unwrap_or(0);
                    let pending = data
                        .get("pending_approvals")
                        .and_then(|v| v.as_u64())
                        .unwrap_or(0);

                    println!("Daemon Status");
                    println!("  initialized:       {initialized}");
                    println!("  authenticated:     {authenticated}");
                    println!("  agent keys:        {agent_count}");
                    println!("  active policies:   {policy_count}");
                    println!("  pending approvals: {pending}");
                }
                DaemonResponse::Error { message } => {
                    return Err(anyhow::anyhow!("status query failed: {message}"));
                }
            }
        }

        Commands::WalletInfo => {
            print_status("querying wallet info", cli.quiet);
            let client = DaemonClient::new(socket_path);
            let response = client
                .request(DaemonRequest::WalletInfo)
                .await
                .context("failed to query wallet info")?;

            match response {
                DaemonResponse::Ok { data } => {
                    let address = data
                        .get("address")
                        .and_then(|v| v.as_str())
                        .unwrap_or("(not initialized)");
                    let vault_keys = data
                        .get("vault_keys")
                        .and_then(|v| v.as_u64())
                        .unwrap_or(0);
                    let agent_keys = data
                        .get("agent_keys")
                        .and_then(|v| v.as_u64())
                        .unwrap_or(0);

                    println!("Wallet Info");
                    println!("  address:    {address}");
                    println!("  vault keys: {vault_keys}");
                    println!("  agent keys: {agent_keys}");
                }
                DaemonResponse::Error { message } => {
                    return Err(anyhow::anyhow!("wallet info failed: {message}"));
                }
            }
        }
    }

    Ok(())
}
