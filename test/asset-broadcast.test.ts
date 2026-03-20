import { describe, it } from "node:test";
import * as assert from "node:assert/strict";
import { resolveToken } from "../src/lib/asset-broadcast.js";

describe("asset-broadcast", () => {
	it("resolves usd1 token", () => {
		const token = resolveToken("usd1");
		assert.ok(token);
		assert.equal(token.mint, "USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB");
		assert.equal(token.decimals, 6);
	});

	it("resolves usdc token", () => {
		const token = resolveToken("usdc");
		assert.ok(token);
		assert.equal(token.mint, "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
		assert.equal(token.decimals, 6);
	});

	it("returns null for unknown token", () => {
		const token = resolveToken("nonexistent");
		assert.equal(token, null);
	});

	it("returns null for sol (native, no mint)", () => {
		// SOL is native, resolveToken should not return it as a mint
		const token = resolveToken("sol");
		assert.equal(token, null);
	});
});
