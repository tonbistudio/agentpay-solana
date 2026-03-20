import { type Command } from "commander";
import { loadConfig, saveConfig, defaultConfig } from "../../packages/config/src/config.js";
import { BUILTIN_CLUSTERS } from "../../packages/config/src/builtins.js";
import { spawnRustBinary } from "./rust.js";

export function registerAdminCommands(program: Command): void {
	const admin = program.command("admin").description("Admin vault management commands");

	admin
		.command("setup")
		.description("Set up a new vault (generate keypair, set password)")
		.option("--reuse-existing", "Reuse an existing daemon/wallet")
		.option("--restore-wallet-from <path>", "Restore from encrypted backup")
		.action(async (opts) => {
			console.log("Setting up AgentPay Solana vault...\n");

			if (opts.restoreWalletFrom) {
				console.log(`Restoring wallet from: ${opts.restoreWalletFrom}`);
				const result = await spawnRustBinary("vault-cli-admin", [
					"setup",
					"--restore-wallet-from",
					opts.restoreWalletFrom,
				]);
				console.log(result.stdout);
				if (result.exitCode !== 0) {
					console.error(result.stderr);
					process.exit(result.exitCode);
				}
				return;
			}

			// Create default config if it doesn't exist
			const config = loadConfig();
			saveConfig(config);

			const result = await spawnRustBinary("vault-cli-admin", [
				"setup",
				...(opts.reuseExisting ? ["--reuse-existing"] : []),
			]);
			console.log(result.stdout);
			if (result.exitCode !== 0) {
				console.error(result.stderr);
				process.exit(result.exitCode);
			}

			console.log("\nNext steps:");
			console.log("1. Fund your wallet with SOL (for fees) and tokens");
			console.log("2. Configure spending policies: solpay admin tui");
			console.log("3. Start transferring: solpay transfer --help");
		});

	admin
		.command("reset")
		.description("Reset the vault (discard all state)")
		.action(async () => {
			console.log("Resetting vault...");
			const result = await spawnRustBinary("vault-cli-admin", ["reset"]);
			console.log(result.stdout);
		});

	admin
		.command("tui")
		.description("Launch interactive TUI policy editor")
		.action(async () => {
			const result = await spawnRustBinary("vault-cli-admin", ["tui"]);
			console.log(result.stdout);
		});

	const token = admin.command("token").description("Manage token spending policies");

	token
		.command("set")
		.description("Set spending limits for a token")
		.requiredOption("--token <key>", "Token key (usd1, usdc, sol)")
		.option("--per-tx <amount>", "Per-transaction maximum", parseFloat)
		.option("--daily <amount>", "Rolling 24h maximum", parseFloat)
		.option("--weekly <amount>", "Rolling 7d maximum", parseFloat)
		.action(async (opts) => {
			const config = loadConfig();
			const tokenConfig = config.tokens[opts.token];
			if (!tokenConfig && opts.token !== "sol") {
				console.error(`Unknown token: ${opts.token}`);
				process.exit(1);
			}

			if (!tokenConfig) {
				// SOL is native
				config.tokens[opts.token] = {
					mint: "native",
					decimals: 9,
					policy: {},
				};
			}

			const target = config.tokens[opts.token];
			if (!target.policy) target.policy = {};
			if (opts.perTx !== undefined) target.policy.perTx = opts.perTx;
			if (opts.daily !== undefined) target.policy.daily = opts.daily;
			if (opts.weekly !== undefined) target.policy.weekly = opts.weekly;

			saveConfig(config);
			console.log(`Updated policies for ${opts.token}:`);
			console.log(JSON.stringify(target.policy, null, 2));
		});

	token
		.command("show")
		.description("Show current token policies")
		.action(() => {
			const config = loadConfig();
			for (const [key, token] of Object.entries(config.tokens)) {
				console.log(`${key}: ${JSON.stringify(token.policy ?? {})}`);
			}
		});

	admin
		.command("list-approvals")
		.description("List pending manual approvals")
		.action(async () => {
			const result = await spawnRustBinary("vault-cli-admin", ["list-approvals"]);
			console.log(result.stdout);
		});

	admin
		.command("approve")
		.description("Approve a pending request")
		.requiredOption("--id <uuid>", "Approval UUID")
		.action(async (opts) => {
			const result = await spawnRustBinary("vault-cli-admin", ["approve", "--id", opts.id]);
			console.log(result.stdout);
		});

	admin
		.command("reject")
		.description("Reject a pending request")
		.requiredOption("--id <uuid>", "Approval UUID")
		.action(async (opts) => {
			const result = await spawnRustBinary("vault-cli-admin", ["reject", "--id", opts.id]);
			console.log(result.stdout);
		});

	admin
		.command("backup")
		.description("Export encrypted backup")
		.requiredOption("--output <path>", "Output file path")
		.action(async (opts) => {
			const result = await spawnRustBinary("vault-cli-admin", [
				"backup",
				"--output",
				opts.output,
			]);
			console.log(result.stdout);
		});

	admin
		.command("restore")
		.description("Restore from encrypted backup")
		.requiredOption("--from <path>", "Backup file path")
		.action(async (opts) => {
			const result = await spawnRustBinary("vault-cli-admin", ["restore", "--from", opts.from]);
			console.log(result.stdout);
		});
}
