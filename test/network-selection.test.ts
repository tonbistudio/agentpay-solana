import { describe, it } from "node:test";
import * as assert from "node:assert/strict";
import { BUILTIN_CLUSTERS } from "../packages/config/src/builtins.js";

describe("network selection (cluster resolution)", () => {
	it("builtin clusters include mainnet and devnet", () => {
		const mainnet = BUILTIN_CLUSTERS.find((c) => c.key === "mainnet");
		const devnet = BUILTIN_CLUSTERS.find((c) => c.key === "devnet");
		assert.ok(mainnet, "mainnet cluster should exist");
		assert.ok(devnet, "devnet cluster should exist");
	});

	it("mainnet cluster uses correct RPC URL", () => {
		const mainnet = BUILTIN_CLUSTERS.find((c) => c.key === "mainnet")!;
		assert.equal(mainnet.rpcUrl, "https://api.mainnet-beta.solana.com");
	});

	it("devnet cluster uses correct RPC URL", () => {
		const devnet = BUILTIN_CLUSTERS.find((c) => c.key === "devnet")!;
		assert.equal(devnet.rpcUrl, "https://api.devnet.solana.com");
	});

	it("cluster lookup by key returns matching profile", () => {
		const lookup = (key: string) => BUILTIN_CLUSTERS.find((c) => c.key === key);
		assert.ok(lookup("mainnet"));
		assert.ok(lookup("devnet"));
		assert.equal(lookup("unknown"), undefined);
	});

	it("cluster names are human-readable", () => {
		const mainnet = BUILTIN_CLUSTERS.find((c) => c.key === "mainnet")!;
		assert.equal(mainnet.name, "Mainnet Beta");
		const devnet = BUILTIN_CLUSTERS.find((c) => c.key === "devnet")!;
		assert.equal(devnet.name, "Devnet");
	});

	it("all builtin clusters have https RPC URLs", () => {
		for (const cluster of BUILTIN_CLUSTERS) {
			assert.ok(
				cluster.rpcUrl.startsWith("https://"),
				`${cluster.key} rpcUrl should use https`,
			);
		}
	});

	it("config cluster falls back to mainnet by default", async () => {
		const { defaultConfig } = await import("../packages/config/src/config.js");
		const config = defaultConfig();
		assert.equal(config.cluster, "mainnet");
	});

	it("config rpc url matches builtin mainnet url", async () => {
		const { defaultConfig } = await import("../packages/config/src/config.js");
		const config = defaultConfig();
		const mainnet = BUILTIN_CLUSTERS.find((c) => c.key === "mainnet")!;
		assert.equal(config.rpcUrl, mainnet.rpcUrl);
	});
});
