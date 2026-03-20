import { type Command } from "commander";
import { readWalletState, walletStatePath } from "./wallet-state.js";

export function registerWalletCommand(program: Command): void {
	program
		.command("wallet")
		.description("Show wallet info (pubkey, cluster)")
		.option("--json", "Output as JSON")
		.action(async (opts) => {
			const state = readWalletState();

			if (!state) {
				if (opts.json) {
					console.log(
						JSON.stringify(
							{
								status: "not_initialized",
								walletFile: walletStatePath(),
								message:
									"Run 'solpay admin setup' to create a wallet",
							},
							null,
							2,
						),
					);
				} else {
					console.error(
						"No wallet found. Run 'solpay admin setup' to initialize.",
					);
					console.error(`Expected wallet state at: ${walletStatePath()}`);
				}
				process.exit(1);
			}

			if (opts.json) {
				console.log(
					JSON.stringify(
						{
							status: "initialized",
							pubkey: state.pubkey,
							cluster: state.cluster,
							walletFile: walletStatePath(),
						},
						null,
						2,
					),
				);
			} else {
				console.log(`Wallet pubkey : ${state.pubkey}`);
				console.log(`Cluster       : ${state.cluster}`);
				console.log(`State file    : ${walletStatePath()}`);
			}
		});
}
