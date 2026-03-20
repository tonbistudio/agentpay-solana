import { describe, it } from "node:test";
import * as assert from "node:assert/strict";
import { execSync } from "node:child_process";
import * as path from "node:path";

const CLI_PATH = path.join(import.meta.dirname, "..", "dist", "cli.cjs");

function runCli(args: string): string {
	try {
		return execSync(`node ${CLI_PATH} ${args}`, {
			encoding: "utf-8",
			timeout: 10000,
		});
	} catch (err: any) {
		return err.stdout || err.stderr || err.message;
	}
}

describe("solpay CLI", () => {
	it("shows help", () => {
		const output = runCli("--help");
		assert.ok(output.includes("solpay"));
		assert.ok(output.includes("admin"));
		assert.ok(output.includes("wallet"));
		assert.ok(output.includes("balance"));
		assert.ok(output.includes("transfer"));
	});

	it("shows version", () => {
		const output = runCli("--version");
		assert.ok(output.includes("0.1.0"));
	});

	it("admin help", () => {
		const output = runCli("admin --help");
		assert.ok(output.includes("setup"));
		assert.ok(output.includes("reset"));
		assert.ok(output.includes("tui"));
		assert.ok(output.includes("token"));
		assert.ok(output.includes("approve"));
		assert.ok(output.includes("reject"));
	});

	it("config show", () => {
		const output = runCli("config show");
		assert.ok(output.includes("cluster"));
		assert.ok(output.includes("rpcUrl"));
	});

	it("bitrefill help", () => {
		const output = runCli("bitrefill --help");
		assert.ok(output.includes("search"));
		assert.ok(output.includes("product"));
		assert.ok(output.includes("buy"));
	});
});
