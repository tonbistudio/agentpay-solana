use clap::{Parser, Subcommand};

mod tui;

#[derive(Parser)]
#[command(name = "solpay-admin", version, about = "AgentPay Solana vault admin CLI")]
struct Cli {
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
        id: String,
    },

    /// Reject a pending request.
    Reject {
        /// The approval UUID.
        #[arg(long)]
        id: String,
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

fn main() {
    let cli = Cli::parse();

    match cli.command {
        Commands::Setup { reuse_existing, restore_wallet_from } => {
            if restore_wallet_from.is_some() {
                println!("Restoring wallet from backup...");
                // TODO: implement restore via daemon socket
            } else if reuse_existing {
                println!("Reusing existing daemon/wallet...");
            } else {
                println!("Setting up new vault...");
                println!("Enter vault password (this will be implemented via daemon IPC).");
            }
            println!("solpay-admin setup: not yet wired to daemon. Use the TypeScript CLI.");
        }
        Commands::Reset => {
            println!("Resetting vault state...");
        }
        Commands::Tui => {
            if let Err(e) = tui::run_tui() {
                eprintln!("TUI error: {e}");
                std::process::exit(1);
            }
        }
        Commands::Token { command } => match command {
            TokenCommands::Set { token, per_tx, daily, weekly } => {
                println!("Setting policies for token '{token}':");
                if let Some(v) = per_tx { println!("  per-tx: {v}"); }
                if let Some(v) = daily { println!("  daily:  {v}"); }
                if let Some(v) = weekly { println!("  weekly: {v}"); }
            }
            TokenCommands::Show => {
                println!("Current token policies: (not yet wired)");
            }
        },
        Commands::ListApprovals => {
            println!("Pending approvals: (not yet wired)");
        }
        Commands::Approve { id } => {
            println!("Approving request {id}...");
        }
        Commands::Reject { id } => {
            println!("Rejecting request {id}...");
        }
        Commands::Backup { output } => {
            println!("Exporting backup to {output}...");
        }
        Commands::Restore { from } => {
            println!("Restoring from {from}...");
        }
    }
}
