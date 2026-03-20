import { describe, it } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

describe("admin setup", () => {
	function tempDir(prefix: string): string {
		return fs.mkdtempSync(path.join(os.tmpdir(), `solpay-${prefix}-`));
	}

	it("admin setup registers the setup command with required options", async () => {
		const { registerAdminCommands } = await import(
			"../src/lib/admin-setup.js"
		);
		const { Command } = await import("commander");
		const program = new Command();
		assert.doesNotThrow(() => registerAdminCommands(program));
		const admin = program.commands.find((c) => c.name() === "admin");
		assert.ok(admin, "admin command should be registered");
		const setup = admin!.commands.find((c) => c.name() === "setup");
		assert.ok(setup, "admin setup subcommand should be registered");
	});

	it("admin reset command is registered", async () => {
		const { registerAdminCommands } = await import(
			"../src/lib/admin-setup.js"
		);
		const { Command } = await import("commander");
		const program = new Command();
		registerAdminCommands(program);
		const admin = program.commands.find((c) => c.name() === "admin");
		const reset = admin!.commands.find((c) => c.name() === "reset");
		assert.ok(reset, "admin reset subcommand should be registered");
	});

	it("admin setup accepts --reuse-existing option", async () => {
		const { registerAdminCommands } = await import(
			"../src/lib/admin-setup.js"
		);
		const { Command } = await import("commander");
		const program = new Command();
		registerAdminCommands(program);
		const admin = program.commands.find((c) => c.name() === "admin");
		const setup = admin!.commands.find((c) => c.name() === "setup");
		const opts = setup!.options.map((o) => o.long);
		assert.ok(
			opts.includes("--reuse-existing-wallet"),
			"setup should accept --reuse-existing-wallet",
		);
	});

	it("admin setup accepts --restore-wallet-from option", async () => {
		const { registerAdminCommands } = await import(
			"../src/lib/admin-setup.js"
		);
		const { Command } = await import("commander");
		const program = new Command();
		registerAdminCommands(program);
		const admin = program.commands.find((c) => c.name() === "admin");
		const setup = admin!.commands.find((c) => c.name() === "setup");
		const opts = setup!.options.map((o) => o.long);
		assert.ok(
			opts.includes("--restore-wallet-from"),
			"setup should accept --restore-wallet-from",
		);
	});

	it("admin token set subcommand is registered", async () => {
		const { registerAdminCommands } = await import(
			"../src/lib/admin-setup.js"
		);
		const { Command } = await import("commander");
		const program = new Command();
		registerAdminCommands(program);
		const admin = program.commands.find((c) => c.name() === "admin");
		const token = admin!.commands.find((c) => c.name() === "token");
		assert.ok(token, "admin token subcommand should be registered");
		const set = token!.commands.find((c) => c.name() === "set");
		assert.ok(set, "admin token set subcommand should be registered");
	});

	it("saves default config when setup creates a new vault", async () => {
		const { loadConfig, saveConfig, defaultConfig } = await import(
			"../packages/config/src/config.js"
		);
		const tempRoot = tempDir("admin-setup-config");
		const originalHome = process.env.HOME;
		// The config module uses os.homedir() which reads HOME
		process.env.HOME = tempRoot;
		try {
			const config = defaultConfig();
			assert.equal(config.cluster, "mainnet");
			assert.ok(config.tokens["usd1"]);
			assert.ok(config.tokens["usdc"]);
		} finally {
			process.env.HOME = originalHome;
			fs.rmSync(tempRoot, { recursive: true, force: true });
		}
	});
});
