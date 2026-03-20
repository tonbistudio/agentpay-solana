import { describe, it } from "node:test";
import * as assert from "node:assert/strict";
import { defaultConfig, loadConfig } from "../packages/config/src/config.js";
import { BUILTIN_CLUSTERS, BUILTIN_TOKENS } from "../packages/config/src/builtins.js";

describe("config", () => {
	it("default config has mainnet cluster", () => {
		const config = defaultConfig();
		assert.equal(config.cluster, "mainnet");
	});

	it("default config has correct RPC URL", () => {
		const config = defaultConfig();
		assert.equal(config.rpcUrl, "https://api.mainnet-beta.solana.com");
	});

	it("default config includes USD1 and USDC tokens", () => {
		const config = defaultConfig();
		assert.ok(config.tokens["usd1"]);
		assert.ok(config.tokens["usdc"]);
		assert.equal(config.tokens["usd1"].mint, "USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB");
		assert.equal(config.tokens["usdc"].mint, "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
	});

	it("builtin clusters are correct", () => {
		assert.equal(BUILTIN_CLUSTERS.length, 2);
		const mainnet = BUILTIN_CLUSTERS.find((c) => c.key === "mainnet");
		const devnet = BUILTIN_CLUSTERS.find((c) => c.key === "devnet");
		assert.ok(mainnet);
		assert.ok(devnet);
		assert.equal(mainnet.rpcUrl, "https://api.mainnet-beta.solana.com");
		assert.equal(devnet.rpcUrl, "https://api.devnet.solana.com");
	});

	it("builtin tokens include SOL, USD1, USDC, 1", () => {
		assert.equal(BUILTIN_TOKENS.length, 4);
		const sol = BUILTIN_TOKENS.find((t) => t.key === "sol");
		const usd1 = BUILTIN_TOKENS.find((t) => t.key === "usd1");
		const usdc = BUILTIN_TOKENS.find((t) => t.key === "usdc");
		const one = BUILTIN_TOKENS.find((t) => t.key === "1");
		assert.ok(sol);
		assert.ok(usd1);
		assert.ok(usdc);
		assert.ok(one);
		assert.equal(sol!.decimals, 9);
		assert.equal(usd1!.decimals, 6);
		assert.equal(usdc!.decimals, 6);
		assert.equal(one!.decimals, 6);
		assert.equal(one!.mint, "GMvCfcZg8YvkkQmwDaAzCtHDrrEtgE74nQpQ7xNabonk");
	});
});
