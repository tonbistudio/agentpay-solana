use clap::{Parser, Subcommand};

#[derive(Parser)]
#[command(name = "solpay-agent", version, about = "AgentPay Solana agent CLI")]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand)]
enum Commands {
    /// Sign a transaction message for the agent.
    Sign {
        /// Agent key ID (UUID).
        #[arg(long)]
        agent_id: String,
        /// Base58-encoded message bytes to sign.
        #[arg(long)]
        message: String,
        /// JSON-serialized SolanaAction for policy evaluation.
        #[arg(long)]
        action: String,
        /// Target cluster.
        #[arg(long, default_value = "mainnet")]
        cluster: String,
    },

    /// Request a lease from the daemon.
    Lease {
        /// Agent key ID (UUID).
        #[arg(long)]
        agent_id: String,
    },

    /// Check agent status.
    Status,
}

fn main() {
    let cli = Cli::parse();

    match cli.command {
        Commands::Sign {
            agent_id,
            message,
            action,
            cluster,
        } => {
            println!("Signing for agent {agent_id} on {cluster}...");
            println!("Message: {message}");
            println!("Action: {action}");
            // TODO: Connect to daemon via Unix socket and sign
            println!("Not yet wired to daemon.");
        }
        Commands::Lease { agent_id } => {
            println!("Requesting lease for agent {agent_id}...");
        }
        Commands::Status => {
            println!("Agent status: (not yet wired)");
        }
    }
}
