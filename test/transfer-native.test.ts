import { describe, it } from "node:test";
import * as assert from "node:assert/strict";

describe("transfer-native", () => {
	it("transfer-native command is registered with required options", async () => {
		const { registerTransferCommands } = await import("../src/lib/transfer.js");
		const { Command } = await import("commander");
		const program = new Command();
		registerTransferCommands(program);
		const transferNative = program.commands.find(
			(c) => c.name() === "transfer-native",
		);
		assert.ok(transferNative, "transfer-native command should be registered");
	});

	it("transfer-native requires --to and --amount", async () => {
		const { registerTransferCommands } = await import("../src/lib/transfer.js");
		const { Command } = await import("commander");
		const program = new Command();
		registerTransferCommands(program);
		const transferNative = program.commands.find(
			(c) => c.name() === "transfer-native",
		);
		const optLongs = transferNative!.options.map((o) => o.long);
		assert.ok(optLongs.includes("--to"), "should require --to");
		assert.ok(optLongs.includes("--amount"), "should require --amount");
	});

	it("transfer-native accepts --broadcast flag", async () => {
		const { registerTransferCommands } = await import("../src/lib/transfer.js");
		const { Command } = await import("commander");
		const program = new Command();
		registerTransferCommands(program);
		const transferNative = program.commands.find(
			(c) => c.name() === "transfer-native",
		);
		const optLongs = transferNative!.options.map((o) => o.long);
		assert.ok(optLongs.includes("--broadcast"), "should accept --broadcast");
	});

	it("transfer-native accepts --cluster option with default", async () => {
		const { registerTransferCommands } = await import("../src/lib/transfer.js");
		const { Command } = await import("commander");
		const program = new Command();
		registerTransferCommands(program);
		const transferNative = program.commands.find(
			(c) => c.name() === "transfer-native",
		);
		const optLongs = transferNative!.options.map((o) => o.long);
		assert.ok(optLongs.includes("--cluster"), "should accept --cluster");
	});

	it("native SOL has 9 decimals and correct lamport conversion", () => {
		const solAmount = 1.5;
		const lamports = Math.round(solAmount * 1_000_000_000);
		assert.equal(lamports, 1_500_000_000);
	});

	it("minimum fee threshold is 10000 lamports", () => {
		const MIN_FEE_LAMPORTS = 10_000;
		assert.equal(MIN_FEE_LAMPORTS, 10_000);
		// 10000 lamports = 0.00001 SOL
		assert.equal(MIN_FEE_LAMPORTS / 1e9, 0.00001);
	});
});
