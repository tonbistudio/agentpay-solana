import { describe, it } from "node:test";
import * as assert from "node:assert/strict";

describe("transfer", () => {
	it("transfer command is registered with required options", async () => {
		const { registerTransferCommands } = await import("../src/lib/transfer.js");
		const { Command } = await import("commander");
		const program = new Command();
		registerTransferCommands(program);
		const transfer = program.commands.find((c) => c.name() === "transfer");
		assert.ok(transfer, "transfer command should be registered");
		const optLongs = transfer!.options.map((o) => o.long);
		assert.ok(optLongs.includes("--token"), "should require --token");
		assert.ok(optLongs.includes("--to"), "should require --to");
		assert.ok(optLongs.includes("--amount"), "should require --amount");
	});

	it("transfer command accepts --broadcast flag", async () => {
		const { registerTransferCommands } = await import("../src/lib/transfer.js");
		const { Command } = await import("commander");
		const program = new Command();
		registerTransferCommands(program);
		const transfer = program.commands.find((c) => c.name() === "transfer");
		const optLongs = transfer!.options.map((o) => o.long);
		assert.ok(optLongs.includes("--broadcast"), "should accept --broadcast");
	});

	it("transfer command accepts --cluster option", async () => {
		const { registerTransferCommands } = await import("../src/lib/transfer.js");
		const { Command } = await import("commander");
		const program = new Command();
		registerTransferCommands(program);
		const transfer = program.commands.find((c) => c.name() === "transfer");
		const optLongs = transfer!.options.map((o) => o.long);
		assert.ok(optLongs.includes("--cluster"), "should accept --cluster");
	});

	it("transfer command accepts --agent-id option", async () => {
		const { registerTransferCommands } = await import("../src/lib/transfer.js");
		const { Command } = await import("commander");
		const program = new Command();
		registerTransferCommands(program);
		const transfer = program.commands.find((c) => c.name() === "transfer");
		const optLongs = transfer!.options.map((o) => o.long);
		assert.ok(optLongs.includes("--agent-id"), "should accept --agent-id");
	});

	it("transfer command accepts --no-create-ata option", async () => {
		const { registerTransferCommands } = await import("../src/lib/transfer.js");
		const { Command } = await import("commander");
		const program = new Command();
		registerTransferCommands(program);
		const transfer = program.commands.find((c) => c.name() === "transfer");
		const optLongs = transfer!.options.map((o) => o.long);
		assert.ok(
			optLongs.includes("--no-create-ata"),
			"should accept --no-create-ata",
		);
	});

	it("broadcast command is registered with --tx option", async () => {
		const { registerTransferCommands } = await import("../src/lib/transfer.js");
		const { Command } = await import("commander");
		const program = new Command();
		registerTransferCommands(program);
		const broadcast = program.commands.find((c) => c.name() === "broadcast");
		assert.ok(broadcast, "broadcast command should be registered");
		const optLongs = broadcast!.options.map((o) => o.long);
		assert.ok(optLongs.includes("--tx"), "broadcast should require --tx");
	});
});
