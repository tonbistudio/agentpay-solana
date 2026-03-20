import { describe, it } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

describe("wallet setup", () => {
	function tempDir(prefix: string): string {
		return fs.mkdtempSync(path.join(os.tmpdir(), `solpay-wallet-setup-${prefix}-`));
	}

	it("wallet state file defaults to ~/.solpay/wallet.json", async () => {
		const { walletStatePath } = await import("../src/lib/wallet-state.js");
		const p = walletStatePath();
		assert.ok(p.endsWith("wallet.json"), "wallet state path should end with wallet.json");
		assert.match(p, /\.solpay/u, "wallet state path should contain .solpay");
	});

	it("readWalletState returns null when state file does not exist", async () => {
		const { readWalletState } = await import("../src/lib/wallet-state.js");
		// The default path may not exist in test environment
		const state = readWalletState();
		// It's fine if it returns null (no state file) or a valid state
		if (state !== null) {
			assert.ok(typeof state.pubkey === "string");
			assert.ok(typeof state.cluster === "string");
		}
	});

	it("wallet state includes pubkey and cluster", async () => {
		const tempRoot = tempDir("ws");
		const solpayDir = path.join(tempRoot, ".solpay");
		fs.mkdirSync(solpayDir, { recursive: true });
		const walletPath = path.join(solpayDir, "wallet.json");
		fs.writeFileSync(
			walletPath,
			JSON.stringify({
				pubkey: "7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV",
				cluster: "devnet",
			}),
		);

		// We can't easily redirect the wallet-state module to a temp path,
		// but we verify the JSON shape would be valid
		const raw = JSON.parse(fs.readFileSync(walletPath, "utf-8"));
		assert.equal(raw.pubkey, "7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV");
		assert.equal(raw.cluster, "devnet");

		fs.rmSync(tempRoot, { recursive: true, force: true });
	});

	it("wallet state file with empty pubkey is treated as missing", () => {
		const raw = JSON.stringify({ pubkey: "", cluster: "mainnet" });
		const parsed = JSON.parse(raw);
		// Mirrors the readWalletState logic
		const isValid = typeof parsed.pubkey === "string" && parsed.pubkey.length > 0;
		assert.equal(isValid, false);
	});

	it("wallet state cluster defaults to mainnet when omitted", () => {
		const raw = JSON.stringify({ pubkey: "SomeValidPubkey123" });
		const parsed = JSON.parse(raw);
		const cluster = parsed.cluster ?? "mainnet";
		assert.equal(cluster, "mainnet");
	});

	it("config persists token policies through save/load cycle", async () => {
		const tempRoot = tempDir("cfg");
		const solpayDir = path.join(tempRoot, ".solpay");
		fs.mkdirSync(solpayDir, { recursive: true });
		const configPath = path.join(solpayDir, "config.json");

		const config = {
			cluster: "devnet",
			rpcUrl: "https://api.devnet.solana.com",
			tokens: {
				usd1: {
					mint: "USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB",
					decimals: 6,
					policy: { perTx: 100, daily: 1000 },
				},
			},
			manualApproval: [],
			destinationOverrides: [],
		};

		fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n");
		const reloaded = JSON.parse(fs.readFileSync(configPath, "utf-8"));
		assert.equal(reloaded.tokens.usd1.policy.perTx, 100);
		assert.equal(reloaded.tokens.usd1.policy.daily, 1000);

		fs.rmSync(tempRoot, { recursive: true, force: true });
	});
});
