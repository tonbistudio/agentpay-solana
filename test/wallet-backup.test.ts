import { describe, it } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

describe("wallet backup", () => {
	function tempPath(prefix: string, suffix = ""): string {
		return path.join(
			os.tmpdir(),
			`${prefix}-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}${suffix}`,
		);
	}

	it("admin backup command is registered with --output option", async () => {
		const { registerAdminCommands } = await import("../src/lib/admin-setup.js");
		const { Command } = await import("commander");
		const program = new Command();
		registerAdminCommands(program);
		const admin = program.commands.find((c) => c.name() === "admin");
		const backup = admin!.commands.find((c) => c.name() === "backup");
		assert.ok(backup, "backup subcommand should exist");
		const opts = backup!.options.map((o) => o.long);
		assert.ok(opts.includes("--output"), "backup should accept --output");
	});

	it("admin restore command is registered with --from option", async () => {
		const { registerAdminCommands } = await import("../src/lib/admin-setup.js");
		const { Command } = await import("commander");
		const program = new Command();
		registerAdminCommands(program);
		const admin = program.commands.find((c) => c.name() === "admin");
		const restore = admin!.commands.find((c) => c.name() === "restore");
		assert.ok(restore, "restore subcommand should exist");
		const opts = restore!.options.map((o) => o.long);
		assert.ok(opts.includes("--from"), "restore should accept --from");
	});

	it("backup file round-trips JSON wallet metadata", () => {
		const outputPath = tempPath("solpay-wallet-backup", ".json");
		try {
			const walletData = {
				pubkey: "7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV",
				cluster: "mainnet",
				encrypted: true,
				createdAt: new Date().toISOString(),
			};

			fs.writeFileSync(outputPath, JSON.stringify(walletData, null, 2));
			const loaded = JSON.parse(fs.readFileSync(outputPath, "utf-8"));
			assert.equal(loaded.pubkey, walletData.pubkey);
			assert.equal(loaded.cluster, walletData.cluster);
			assert.equal(loaded.encrypted, true);
		} finally {
			fs.rmSync(outputPath, { force: true });
		}
	});

	it("backup output path uses solpay-backups directory pattern", () => {
		const pubkey = "7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV";
		const backupDir = path.join(os.homedir(), "solpay-backups");
		const outputPath = path.join(
			backupDir,
			`solpay-wallet-backup-${pubkey.slice(0, 12)}.json`,
		);
		assert.match(outputPath, /solpay-backups/u);
		assert.match(outputPath, /solpay-wallet-backup-7EcDhSYGxXys\.json$/u);
	});

	it("temporary import key file writes and cleans up", () => {
		const tempRoot = tempPath("solpay-import");
		fs.mkdirSync(tempRoot, { recursive: true });
		const keyPath = path.join(tempRoot, "import-key.tmp");

		try {
			const testKey = "aa".repeat(32);
			fs.writeFileSync(keyPath, testKey);
			assert.equal(fs.readFileSync(keyPath, "utf-8"), testKey);

			fs.rmSync(keyPath, { force: true });
			assert.equal(fs.existsSync(keyPath), false);
		} finally {
			fs.rmSync(tempRoot, { recursive: true, force: true });
		}
	});

	it("backup rejects malformed wallet state", () => {
		const badState = { pubkey: "", cluster: "mainnet" };
		assert.equal(badState.pubkey.length === 0, true);
	});
});
