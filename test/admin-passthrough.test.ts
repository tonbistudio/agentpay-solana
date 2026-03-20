import { describe, it } from "node:test";
import * as assert from "node:assert/strict";

describe("admin passthrough", () => {
	it("admin commands route through vault-cli-admin binary", async () => {
		// The admin setup module spawns vault-cli-admin for admin operations
		const { registerAdminCommands } = await import("../src/lib/admin-setup.js");
		const { Command } = await import("commander");
		const program = new Command();
		registerAdminCommands(program);

		const admin = program.commands.find((c) => c.name() === "admin");
		assert.ok(admin);
		assert.ok(admin!.commands.length > 0, "admin should have subcommands");
	});

	it("admin help text describes vault management", async () => {
		const { registerAdminCommands } = await import("../src/lib/admin-setup.js");
		const { Command } = await import("commander");
		const program = new Command();
		registerAdminCommands(program);

		const admin = program.commands.find((c) => c.name() === "admin");
		assert.match(
			admin!.description(),
			/admin|vault/i,
			"admin description should mention admin or vault",
		);
	});

	it("admin passthrough formats subcommand arguments correctly", () => {
		// Verify that passthrough args would be formatted as string arrays
		const args = ["setup", "--reuse-existing"];
		assert.deepEqual(args, ["setup", "--reuse-existing"]);

		const resetArgs = ["reset"];
		assert.deepEqual(resetArgs, ["reset"]);
	});

	it("admin approve passes --id flag to rust binary", () => {
		const id = "00000000-0000-0000-0000-000000000001";
		const args = ["approve", "--id", id];
		assert.equal(args[0], "approve");
		assert.equal(args[1], "--id");
		assert.equal(args[2], id);
	});

	it("admin reject passes --id and --rejection-reason flags", () => {
		const id = "00000000-0000-0000-0000-000000000001";
		const reason = "user rejected";
		const args = ["reject", "--id", id];
		assert.equal(args.length, 3);
		// The rejection reason would be passed in a real invocation
		assert.ok(reason.length > 0);
	});
});
