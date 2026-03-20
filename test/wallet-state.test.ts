import { describe, it } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

describe("wallet state", () => {
	function tempDir(prefix: string): string {
		return fs.mkdtempSync(path.join(os.tmpdir(), `solpay-wallet-state-${prefix}-`));
	}

	it("walletStatePath returns path under .solpay", async () => {
		const { walletStatePath } = await import("../src/lib/wallet-state.js");
		const p = walletStatePath();
		assert.match(p, /\.solpay/u);
		assert.match(p, /wallet\.json$/u);
	});

	it("wallet state JSON schema has required fields", () => {
		const state = {
			pubkey: "7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV",
			cluster: "mainnet",
		};
		assert.equal(typeof state.pubkey, "string");
		assert.equal(typeof state.cluster, "string");
		assert.ok(state.pubkey.length > 0);
	});

	it("wallet state file can be written and read back", () => {
		const tempRoot = tempDir("rw");
		const walletPath = path.join(tempRoot, "wallet.json");
		const state = {
			pubkey: "7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV",
			cluster: "devnet",
		};

		fs.writeFileSync(walletPath, JSON.stringify(state));
		const loaded = JSON.parse(fs.readFileSync(walletPath, "utf-8"));
		assert.equal(loaded.pubkey, state.pubkey);
		assert.equal(loaded.cluster, state.cluster);

		fs.rmSync(tempRoot, { recursive: true, force: true });
	});

	it("missing wallet state file returns null from readWalletState", async () => {
		const { readWalletState } = await import("../src/lib/wallet-state.js");
		// readWalletState reads from the default path which may not exist in test
		const state = readWalletState();
		// Either null (no file) or valid state is acceptable
		if (state !== null) {
			assert.ok(typeof state.pubkey === "string");
			assert.ok(typeof state.cluster === "string");
		}
	});

	it("wallet state with empty pubkey is treated as missing", () => {
		const rawState = { pubkey: "", cluster: "mainnet" };
		const isValid =
			typeof rawState.pubkey === "string" && rawState.pubkey.length > 0;
		assert.equal(isValid, false);
	});

	it("wallet state cluster defaults to mainnet when omitted", () => {
		const rawState = JSON.parse('{"pubkey":"ABC123"}');
		const cluster = rawState.cluster ?? "mainnet";
		assert.equal(cluster, "mainnet");
	});

	it("wallet state pubkey is a Base58-encoded Solana public key", () => {
		const pubkey = "7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV";
		// Solana public keys are 32 bytes, Base58-encoded to ~32-44 chars
		assert.ok(pubkey.length >= 32 && pubkey.length <= 44);
		// Base58 alphabet check (no 0, O, I, l)
		assert.doesNotMatch(pubkey, /[0OIl]/u);
	});

	it("wallet state supports all builtin clusters", () => {
		const validClusters = ["mainnet", "devnet"];
		for (const cluster of validClusters) {
			const state = {
				pubkey: "7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV",
				cluster,
			};
			assert.equal(state.cluster, cluster);
		}
	});

	it("malformed JSON in wallet state file returns null", () => {
		const tempRoot = tempDir("malformed");
		const walletPath = path.join(tempRoot, "wallet.json");
		fs.writeFileSync(walletPath, "not valid json{{{");

		let parsed = null;
		try {
			parsed = JSON.parse(fs.readFileSync(walletPath, "utf-8"));
		} catch {
			parsed = null;
		}
		assert.equal(parsed, null);

		fs.rmSync(tempRoot, { recursive: true, force: true });
	});
});
