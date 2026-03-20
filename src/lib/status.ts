/**
 * @deprecated Use status-repair-cli.ts instead. This stub hardcodes
 * daemonRunning: false and walletInitialized: false. The complete
 * implementation with real health checks lives in status-repair-cli.ts.
 */
import { type Command } from "commander";
import { loadConfig } from "../../packages/config/src/config.js";
import { SolanaRpc } from "../../packages/rpc/src/rpc.js";

export function registerStatusCommand(program: Command): void {
	program
		.command("status")
		.description("Check wallet and daemon health")
		.option("--json", "Output as JSON")
		.action(async (opts) => {
			const config = loadConfig();
			const status: Record<string, unknown> = {
				cluster: config.cluster,
				rpcUrl: config.rpcUrl,
				configuredTokens: Object.keys(config.tokens),
			};

			// Check RPC connectivity
			try {
				const rpc = new SolanaRpc(config.rpcUrl);
				const conn = rpc.getConnection();
				const version = await conn.getVersion();
				status["rpcConnected"] = true;
				status["solanaVersion"] = version["solana-core"];
			} catch {
				status["rpcConnected"] = false;
			}

			// TODO: Check daemon status via socket
			status["daemonRunning"] = false;
			status["walletInitialized"] = false;

			if (opts.json) {
				console.log(JSON.stringify(status, null, 2));
			} else {
				console.log("AgentPay Solana Status:");
				console.log(`  Cluster:    ${status["cluster"]}`);
				console.log(`  RPC URL:    ${status["rpcUrl"]}`);
				console.log(`  RPC:        ${status["rpcConnected"] ? "connected" : "disconnected"}`);
				console.log(`  Daemon:     ${status["daemonRunning"] ? "running" : "not running"}`);
				console.log(`  Wallet:     ${status["walletInitialized"] ? "initialized" : "not initialized"}`);
				console.log(`  Tokens:     ${(status["configuredTokens"] as string[]).join(", ")}`);
			}
		});
}
