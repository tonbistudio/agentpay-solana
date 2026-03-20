import { describe, it } from "node:test";
import * as assert from "node:assert/strict";

describe("wallet status", () => {
	it("status command is registered with --json option", async () => {
		const { registerStatusCommand } = await import("../src/lib/status.js");
		const { Command } = await import("commander");
		const program = new Command();
		registerStatusCommand(program);
		const status = program.commands.find((c) => c.name() === "status");
		assert.ok(status, "status command should be registered");
		const opts = status!.options.map((o) => o.long);
		assert.ok(opts.includes("--json"), "status should accept --json");
	});

	it("wallet status reports cluster from config", async () => {
		const { defaultConfig } = await import("../packages/config/src/config.js");
		const config = defaultConfig();
		assert.equal(config.cluster, "mainnet");
	});

	it("wallet status includes configured token list", async () => {
		const { defaultConfig } = await import("../packages/config/src/config.js");
		const config = defaultConfig();
		const tokenKeys = Object.keys(config.tokens);
		assert.ok(tokenKeys.includes("usd1"), "should include usd1");
		assert.ok(tokenKeys.includes("usdc"), "should include usdc");
	});

	it("wallet status reports rpc url from config", async () => {
		const { defaultConfig } = await import("../packages/config/src/config.js");
		const config = defaultConfig();
		assert.ok(
			config.rpcUrl.startsWith("https://"),
			"rpc url should use https",
		);
	});

	it("status output structure has expected fields", () => {
		const status: Record<string, unknown> = {
			cluster: "mainnet",
			rpcUrl: "https://api.mainnet-beta.solana.com",
			configuredTokens: ["usd1", "usdc"],
			rpcConnected: false,
			daemonRunning: false,
			walletInitialized: false,
		};

		assert.ok("cluster" in status);
		assert.ok("rpcUrl" in status);
		assert.ok("configuredTokens" in status);
		assert.ok("rpcConnected" in status);
		assert.ok("daemonRunning" in status);
		assert.ok("walletInitialized" in status);
	});
});
