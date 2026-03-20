use clap::{Parser, Subcommand};

#[derive(Parser)]
#[command(
    name = "solpay-system-keychain",
    version,
    about = "AgentPay Solana keychain helper for vault password storage"
)]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand)]
enum Commands {
    /// Store the vault password in the system keychain.
    Store,
    /// Retrieve the vault password from the system keychain.
    Retrieve,
    /// Delete the vault password from the system keychain.
    Delete,
}

fn main() {
    let cli = Cli::parse();

    match cli.command {
        Commands::Store => {
            println!("Storing vault password in system keychain...");
            // TODO: macOS Keychain / Linux Secret Service integration
            println!("Not yet implemented.");
        }
        Commands::Retrieve => {
            println!("Retrieving vault password from system keychain...");
            println!("Not yet implemented.");
        }
        Commands::Delete => {
            println!("Deleting vault password from system keychain...");
            println!("Not yet implemented.");
        }
    }
}
