import { describe, it } from "node:test";
import * as assert from "node:assert/strict";
import { SolanaRpc } from "../packages/rpc/src/rpc.js";

describe("SolanaRpc", () => {
	// These tests hit devnet — skip in CI without network
	const rpc = new SolanaRpc("https://api.devnet.solana.com");

	it("can get balance for a known address", async () => {
		// System program account always exists
		const balance = await rpc.getBalance("11111111111111111111111111111111");
		assert.equal(typeof balance, "number");
		assert.ok(balance >= 0);
	});

	it("can get recent blockhash", async () => {
		const { blockhash, lastValidBlockHeight } = await rpc.getRecentBlockhash();
		assert.ok(blockhash.length > 20);
		assert.ok(lastValidBlockHeight > 0);
	});

	it("returns zero for nonexistent token account", async () => {
		// Random address unlikely to have a USDC ATA
		const bal = await rpc.getTokenBalance(
			"11111111111111111111111111111111",
			"EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
		);
		assert.equal(bal.amount, "0");
	});
});
