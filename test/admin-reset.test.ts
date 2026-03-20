import { describe, it } from "node:test";
import * as assert from "node:assert/strict";

describe("admin reset", () => {
	it("admin reset command is registered with correct description", async () => {
		const { registerAdminCommands } = await import(
			"../src/lib/admin-setup.js"
		);
		const { Command } = await import("commander");
		const program = new Command();
		registerAdminCommands(program);
		const admin = program.commands.find((c) => c.name() === "admin");
		assert.ok(admin, "admin command should exist");
		const reset = admin!.commands.find((c) => c.name() === "reset");
		assert.ok(reset, "reset subcommand should exist");
		assert.match(
			reset!.description(),
			/reset/i,
			"reset description should mention reset",
		);
	});

	it("admin tui command is registered", async () => {
		const { registerAdminCommands } = await import(
			"../src/lib/admin-setup.js"
		);
		const { Command } = await import("commander");
		const program = new Command();
		registerAdminCommands(program);
		const admin = program.commands.find((c) => c.name() === "admin");
		const tui = admin!.commands.find((c) => c.name() === "tui");
		assert.ok(tui, "admin tui subcommand should be registered");
	});

	it("admin backup and restore commands are registered", async () => {
		const { registerAdminCommands } = await import(
			"../src/lib/admin-setup.js"
		);
		const { Command } = await import("commander");
		const program = new Command();
		registerAdminCommands(program);
		const admin = program.commands.find((c) => c.name() === "admin");
		const backup = admin!.commands.find((c) => c.name() === "backup");
		const restore = admin!.commands.find((c) => c.name() === "restore");
		assert.ok(backup, "admin backup subcommand should be registered");
		assert.ok(restore, "admin restore subcommand should be registered");
	});

	it("admin list-approvals, approve, and reject commands are registered", async () => {
		const { registerAdminCommands } = await import(
			"../src/lib/admin-setup.js"
		);
		const { Command } = await import("commander");
		const program = new Command();
		registerAdminCommands(program);
		const admin = program.commands.find((c) => c.name() === "admin");
		const listApprovals = admin!.commands.find(
			(c) => c.name() === "list-approvals",
		);
		const approve = admin!.commands.find((c) => c.name() === "approve");
		const reject = admin!.commands.find((c) => c.name() === "reject");
		assert.ok(listApprovals, "list-approvals should be registered");
		assert.ok(approve, "approve should be registered");
		assert.ok(reject, "reject should be registered");
	});
});
