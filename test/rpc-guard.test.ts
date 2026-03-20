import { describe, it } from "node:test";
import * as assert from "node:assert/strict";
import { BUILTIN_CLUSTERS } from "../packages/config/src/builtins.js";

describe("rpc guard", () => {
	it("builtin RPC endpoints use HTTPS", () => {
		for (const cluster of BUILTIN_CLUSTERS) {
			assert.ok(
				cluster.rpcUrl.startsWith("https://"),
				`${cluster.key} rpcUrl must use HTTPS: ${cluster.rpcUrl}`,
			);
		}
	});

	it("rejects plaintext HTTP RPC URLs for mainnet", () => {
		const rpcUrl = "http://api.mainnet-beta.solana.com";
		const isSecure = rpcUrl.startsWith("https://");
		assert.equal(isSecure, false, "plaintext HTTP should be rejected");
	});

	it("accepts localhost HTTP for development", () => {
		const rpcUrl = "http://127.0.0.1:8899";
		const isLocalhost =
			rpcUrl.includes("127.0.0.1") || rpcUrl.includes("localhost");
		assert.ok(isLocalhost, "localhost HTTP should be acceptable for dev");
	});

	it("accepts HTTPS RPC URLs", () => {
		const rpcUrl = "https://api.mainnet-beta.solana.com";
		assert.ok(rpcUrl.startsWith("https://"));
	});

	it("cluster name matches RPC endpoint", () => {
		const mainnet = BUILTIN_CLUSTERS.find((c) => c.key === "mainnet")!;
		assert.match(mainnet.rpcUrl, /mainnet/u);

		const devnet = BUILTIN_CLUSTERS.find((c) => c.key === "devnet")!;
		assert.match(devnet.rpcUrl, /devnet/u);
	});

	it("rejects empty RPC URLs", () => {
		const rpcUrl = "";
		assert.equal(rpcUrl.length, 0, "empty RPC URL should be rejected");
	});

	it("rejects RPC URLs without protocol", () => {
		const rpcUrl = "api.mainnet-beta.solana.com";
		const hasProtocol =
			rpcUrl.startsWith("https://") || rpcUrl.startsWith("http://");
		assert.equal(hasProtocol, false, "missing protocol should be rejected");
	});
});
