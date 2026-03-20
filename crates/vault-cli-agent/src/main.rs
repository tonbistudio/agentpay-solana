use std::path::PathBuf;

use anyhow::{Context, Result};
use clap::{Parser, Subcommand};
use uuid::Uuid;
use vault_sdk_agent::{AgentOperations, SignResponse, SocketAgent};
use vault_transport_unix::client::DaemonClient;
use vault_transport_unix::protocol::{DaemonRequest, DaemonResponse};

#[derive(Parser)]
#[command(name = "solpay-agent", version, about = "AgentPay Solana agent CLI")]
struct Cli {
    /// Agent key ID (UUID).
    #[arg(long, env = "SOLPAY_AGENT_KEY_ID", value_name = "UUID")]
    agent_key_id: Uuid,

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
    /// Sign a transaction message for the agent via policy checks.
    ///
    /// This is the raw signing command used by the TypeScript CLI. It sends the
    /// pre-serialized action and message bytes to the daemon, receives a
    /// signature, and prints it as base58 on stdout.
    Sign {
        /// Base58-encoded message bytes to sign.
        #[arg(long)]
        message: String,

        /// JSON-serialized SolanaAction for policy evaluation.
        #[arg(long)]
        action: String,

        /// Target cluster (mainnet, devnet, testnet).
        #[arg(long, default_value = "mainnet")]
        cluster: String,
    },

    /// Transfer native SOL through policy checks.
    TransferNative {
        /// Recipient address (base58).
        #[arg(long)]
        to: String,

        /// Amount in lamports.
        #[arg(long)]
        lamports: u64,

        /// Target cluster.
        #[arg(long, default_value = "mainnet")]
        cluster: String,
    },

    /// Transfer SPL tokens through policy checks.
    TransferSpl {
        /// Token mint address (base58).
        #[arg(long)]
        mint: String,

        /// Recipient address (base58).
        #[arg(long)]
        to: String,

        /// Amount in token base units.
        #[arg(long)]
        amount: u64,

        /// Token decimals.
        #[arg(long, default_value_t = 6)]
        decimals: u8,

        /// Create associated token account if it doesn't exist.
        #[arg(long, default_value_t = false)]
        create_ata: bool,

        /// Target cluster.
        #[arg(long, default_value = "mainnet")]
        cluster: String,
    },

    /// Request a lease from the daemon.
    Lease,

    /// Check daemon status.
    Status,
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
        Commands::Sign {
            message,
            action,
            cluster,
        } => {
            print_status("connecting to daemon", cli.quiet);

            let action: vault_domain::SolanaAction = serde_json::from_str(&action)
                .context("failed to parse action JSON")?;

            let message_bytes = bs58::decode(&message)
                .into_vec()
                .context("failed to decode base58 message")?;

            // For raw sign, we need a lease first, then send SignForAgent
            let client = DaemonClient::new(socket_path.clone());

            // Obtain lease
            let lease_resp = client
                .request(DaemonRequest::IssueLease {
                    agent_key_id: cli.agent_key_id,
                })
                .await
                .context("failed to obtain lease")?;

            let lease_token = match lease_resp {
                DaemonResponse::Ok { data } => data
                    .get("lease_token")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| anyhow::anyhow!("lease response missing lease_token"))?
                    .to_string(),
                DaemonResponse::Error { message } => {
                    return Err(anyhow::anyhow!("lease failed: {message}"));
                }
            };

            print_status("submitting sign request", cli.quiet);

            // New connection for the sign request (each request is one connection)
            let client = DaemonClient::new(socket_path);
            let sign_resp = client
                .request(DaemonRequest::SignForAgent {
                    lease_token,
                    agent_key_id: cli.agent_key_id,
                    action,
                    message: message_bytes,
                    cluster,
                })
                .await
                .context("sign request failed")?;

            match sign_resp {
                DaemonResponse::Ok { data } => {
                    let status = data
                        .get("status")
                        .and_then(|v| v.as_str())
                        .unwrap_or("unknown");

                    match status {
                        "signed" => {
                            let sig = data
                                .get("signature")
                                .and_then(|v| v.as_str())
                                .ok_or_else(|| anyhow::anyhow!("missing signature in response"))?;
                            // Output signature as base58 on stdout (consumed by TS CLI)
                            println!("{sig}");
                        }
                        "manual_approval_required" => {
                            let approval_id = data
                                .get("approval_id")
                                .and_then(|v| v.as_str())
                                .unwrap_or("(unknown)");
                            let decision = data
                                .get("decision")
                                .and_then(|v| v.as_str())
                                .unwrap_or("manual approval required");
                            eprintln!("manual approval required: {decision}");
                            eprintln!("approval_id: {approval_id}");
                            eprintln!(
                                "approve with: solpay-admin approve --id {approval_id}"
                            );
                            std::process::exit(2);
                        }
                        "denied" => {
                            let reasons: Vec<String> = data
                                .get("reasons")
                                .and_then(|v| v.as_array())
                                .map(|arr| {
                                    arr.iter()
                                        .filter_map(|v| v.as_str().map(String::from))
                                        .collect()
                                })
                                .unwrap_or_default();
                            let decision = data
                                .get("decision")
                                .and_then(|v| v.as_str())
                                .unwrap_or("denied");
                            if reasons.is_empty() {
                                eprintln!("denied: {decision}");
                            } else {
                                eprintln!("denied: {}", reasons.join("; "));
                            }
                            std::process::exit(3);
                        }
                        _ => {
                            return Err(anyhow::anyhow!(
                                "unexpected response status: {status}"
                            ));
                        }
                    }
                }
                DaemonResponse::Error { message } => {
                    return Err(anyhow::anyhow!("sign failed: {message}"));
                }
            }
        }

        Commands::TransferNative {
            to,
            lamports,
            cluster,
        } => {
            let to_addr = vault_domain::SolanaAddress::new(&to)
                .map_err(|e| anyhow::anyhow!("invalid recipient address: {e}"))?;

            let agent = SocketAgent::new(socket_path, cli.agent_key_id);

            print_status(
                &format!("transferring {lamports} lamports to {to}"),
                cli.quiet,
            );
            let response = agent.transfer_native(&to_addr, lamports, &cluster).await;
            handle_sign_response(response, cli.quiet)?;
        }

        Commands::TransferSpl {
            mint,
            to,
            amount,
            decimals,
            create_ata,
            cluster,
        } => {
            let mint_addr = vault_domain::SolanaAddress::new(&mint)
                .map_err(|e| anyhow::anyhow!("invalid mint address: {e}"))?;
            let to_addr = vault_domain::SolanaAddress::new(&to)
                .map_err(|e| anyhow::anyhow!("invalid recipient address: {e}"))?;

            let agent = SocketAgent::new(socket_path, cli.agent_key_id);

            print_status(
                &format!("transferring {amount} tokens (mint: {mint}) to {to}"),
                cli.quiet,
            );
            let response = agent
                .transfer_spl(&mint_addr, &to_addr, amount, decimals, create_ata, &cluster)
                .await;
            handle_sign_response(response, cli.quiet)?;
        }

        Commands::Lease => {
            print_status("requesting lease from daemon", cli.quiet);
            let client = DaemonClient::new(socket_path);
            let response = client
                .request(DaemonRequest::IssueLease {
                    agent_key_id: cli.agent_key_id,
                })
                .await
                .context("failed to request lease")?;

            match response {
                DaemonResponse::Ok { data } => {
                    let lease_token = data
                        .get("lease_token")
                        .and_then(|v| v.as_str())
                        .unwrap_or("(unknown)");
                    let expires_at = data
                        .get("expires_at")
                        .and_then(|v| v.as_str())
                        .unwrap_or("(unknown)");
                    println!("lease_token: {lease_token}");
                    println!("expires_at: {expires_at}");
                }
                DaemonResponse::Error { message } => {
                    return Err(anyhow::anyhow!("lease request failed: {message}"));
                }
            }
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
                    println!(
                        "{}",
                        serde_json::to_string_pretty(&data).unwrap_or_default()
                    );
                }
                DaemonResponse::Error { message } => {
                    return Err(anyhow::anyhow!("status query failed: {message}"));
                }
            }
        }
    }

    Ok(())
}

fn handle_sign_response(
    response: Result<SignResponse, vault_sdk_agent::AgentError>,
    quiet: bool,
) -> Result<()> {
    match response {
        Ok(SignResponse::Signed { signature, .. }) => {
            let sig_bs58 = bs58::encode(&signature.bytes).into_string();
            if !quiet {
                eprintln!("==> signed successfully");
            }
            println!("{sig_bs58}");
            Ok(())
        }
        Ok(SignResponse::ManualApprovalRequired {
            approval_id,
            description,
        }) => {
            eprintln!("manual approval required: {description}");
            eprintln!("approval_id: {approval_id}");
            eprintln!("approve with: solpay-admin approve --id {approval_id}");
            std::process::exit(2);
        }
        Ok(SignResponse::Denied { reason }) => {
            eprintln!("denied: {reason}");
            std::process::exit(3);
        }
        Err(err) => Err(anyhow::anyhow!("{err}")),
    }
}
