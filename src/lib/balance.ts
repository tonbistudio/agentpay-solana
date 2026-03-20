import { type Command } from "commander";
import { SolanaRpc } from "../../packages/rpc/src/rpc.js";
import { loadConfig } from "../../packages/config/src/config.js";
import { BUILTIN_TOKENS } from "../../packages/config/src/builtins.js";
import { readWalletState, walletStatePath } from "./wallet-state.js";

export function registerBalanceCommand(program: Command): void {
	program
		.command("balance")
		.description("Check wallet balances (SOL + configured SPL tokens)")
		.option("--token <key>", "Specific token to check")
		.option("--json", "Output as JSON")
		.option("--pubkey <address>", "Check balance of a specific address")
		.action(async (opts) => {
			const config = loadConfig();
			const rpc = new SolanaRpc(config.rpcUrl);

			// Auto-detect wallet from state file, with --pubkey override
			let pubkey = opts.pubkey;
			if (!pubkey) {
				const state = readWalletState();
				if (state) {
					pubkey = state.pubkey;
				}
			}

			if (!pubkey) {
				console.error(
					"No wallet found. Run 'solpay admin setup' first, or use --pubkey <address>.",
				);
				console.error(
					`Expected wallet state at: ${walletStatePath()}`,
				);
				process.exit(1);
			}

			const balances: Record<string, { amount: string; uiAmount: number | null }> = {};

			try {
				if (!opts.token || opts.token === "sol") {
					const lamports = await rpc.getBalance(pubkey);
					const sol = lamports / 1_000_000_000;
					balances["SOL"] = {
						amount: lamports.toString(),
						uiAmount: sol,
					};
				}

				if (!opts.token || opts.token !== "sol") {
					const tokensToCheck = opts.token
						? [opts.token]
						: Object.keys(config.tokens);

					for (const key of tokensToCheck) {
						const tokenConfig = config.tokens[key];
						if (!tokenConfig || tokenConfig.mint === "native") continue;

						const bal = await rpc.getTokenBalance(pubkey, tokenConfig.mint);
						const builtin = BUILTIN_TOKENS.find((t) => t.key === key);
						const label = builtin?.name ?? key.toUpperCase();
						balances[label] = {
							amount: bal.amount,
							uiAmount: bal.uiAmount,
						};
					}
				}
			} catch (err) {
				console.error(`RPC error: ${err}`);
				process.exit(1);
			}

			if (opts.json) {
				console.log(JSON.stringify({ pubkey, balances }, null, 2));
			} else {
				console.log(`Balances for ${pubkey}:`);
				for (const [token, bal] of Object.entries(balances)) {
					console.log(`  ${token}: ${bal.uiAmount ?? bal.amount}`);
				}
			}
		});
}
