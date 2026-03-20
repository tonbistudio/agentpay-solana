import { describe, it } from "node:test";
import * as assert from "node:assert/strict";

const TEST_AGENT_KEY_ID = "00000000-0000-0000-0000-000000000001";

describe("agent auth", () => {
	it("resolveAgentAuthToken rejects conflicting argv and stdin sources", async () => {
		const { resolveAgentAuthToken } = await import("../src/lib/agent-auth.js");

		await assert.rejects(
			() =>
				resolveAgentAuthToken({
					cliToken: "argv-token",
					cliTokenStdin: true,
					readFromStdin: async () => "stdin-token",
				}),
			/conflicts with --agent-auth-token-stdin/,
		);
	});

	it("resolveAgentAuthToken reads and returns stdin tokens", async () => {
		const { resolveAgentAuthToken } = await import("../src/lib/agent-auth.js");

		const resolved = await resolveAgentAuthToken({
			cliTokenStdin: true,
			readFromStdin: async (label: string) => {
				assert.equal(label, "agentAuthToken");
				return "stdin-token";
			},
		});

		assert.deepEqual(resolved, { token: "stdin-token", source: "stdin" });
	});

	it("resolveAgentAuthToken rejects argv fallback unless explicitly allowed", async () => {
		const { resolveAgentAuthToken } = await import("../src/lib/agent-auth.js");

		await assert.rejects(
			() =>
				resolveAgentAuthToken({
					agentKeyId: TEST_AGENT_KEY_ID,
					cliToken: "argv-token",
					readFromStdin: async () => "stdin-token",
				}),
			/--agent-auth-token is disabled by default/,
		);
	});

	it("resolveAgentAuthToken allows argv fallback when explicitly enabled", async () => {
		const { resolveAgentAuthToken } = await import("../src/lib/agent-auth.js");

		const resolved = await resolveAgentAuthToken({
			agentKeyId: TEST_AGENT_KEY_ID,
			cliToken: "argv-token",
			allowLegacySource: true,
			readFromStdin: async () => "stdin-token",
		});

		assert.deepEqual(resolved, { token: "argv-token", source: "argv" });
	});

	it("resolveAgentAuthToken prefers keychain over legacy config/env sources", async () => {
		const { resolveAgentAuthToken } = await import("../src/lib/agent-auth.js");

		const resolved = await resolveAgentAuthToken({
			agentKeyId: TEST_AGENT_KEY_ID,
			keychainToken: "keychain-token",
			configToken: "config-token",
			envToken: "env-token",
			readFromStdin: async () => {
				throw new Error("stdin should not be used");
			},
		});

		assert.deepEqual(resolved, { token: "keychain-token", source: "keychain" });
	});

	it("resolveAgentAuthToken rejects config fallback unless explicitly allowed", async () => {
		const { resolveAgentAuthToken } = await import("../src/lib/agent-auth.js");

		await assert.rejects(
			() =>
				resolveAgentAuthToken({
					agentKeyId: TEST_AGENT_KEY_ID,
					configToken: "config-token",
					readFromStdin: async () => "stdin-token",
				}),
			/config\.json is disabled by default/,
		);
	});

	it("resolveAgentAuthToken allows config fallback when explicitly enabled", async () => {
		const { resolveAgentAuthToken } = await import("../src/lib/agent-auth.js");

		const resolved = await resolveAgentAuthToken({
			agentKeyId: TEST_AGENT_KEY_ID,
			configToken: "config-token",
			allowLegacySource: true,
			readFromStdin: async () => "stdin-token",
		});

		assert.deepEqual(resolved, { token: "config-token", source: "config" });
	});

	it("resolveAgentAuthToken rejects env fallback unless explicitly allowed", async () => {
		const { resolveAgentAuthToken } = await import("../src/lib/agent-auth.js");

		await assert.rejects(
			() =>
				resolveAgentAuthToken({
					agentKeyId: TEST_AGENT_KEY_ID,
					envToken: "env-token",
					readFromStdin: async () => "stdin-token",
				}),
			/SOLPAY_AGENT_AUTH_TOKEN is disabled by default/,
		);
	});

	it("resolveAgentAuthToken allows env fallback when explicitly enabled", async () => {
		const { resolveAgentAuthToken } = await import("../src/lib/agent-auth.js");

		const resolved = await resolveAgentAuthToken({
			agentKeyId: TEST_AGENT_KEY_ID,
			envToken: "env-token",
			allowLegacySource: true,
			readFromStdin: async () => "stdin-token",
		});

		assert.deepEqual(resolved, { token: "env-token", source: "env" });
	});

	it("resolveAgentAuthToken rejects malformed keychain tokens", async () => {
		const { resolveAgentAuthToken } = await import("../src/lib/agent-auth.js");

		await assert.rejects(
			() =>
				resolveAgentAuthToken({
					agentKeyId: TEST_AGENT_KEY_ID,
					keychainToken: "   \n",
					configToken: "config-token",
					allowLegacySource: true,
					readFromStdin: async () => "stdin-token",
				}),
			/agentAuthToken is required/,
		);
	});

	it("resolveAgentAuthToken rejects oversized legacy env tokens", async () => {
		const { resolveAgentAuthToken } = await import("../src/lib/agent-auth.js");

		await assert.rejects(
			() =>
				resolveAgentAuthToken({
					agentKeyId: TEST_AGENT_KEY_ID,
					envToken: "a".repeat(16 * 1024 + 1),
					allowLegacySource: true,
					readFromStdin: async () => "stdin-token",
				}),
			/agentAuthToken must not exceed 16384 bytes/,
		);
	});

	it("resolveAgentAuthToken requires a token when no source is available", async () => {
		const { resolveAgentAuthToken } = await import("../src/lib/agent-auth.js");

		await assert.rejects(
			() =>
				resolveAgentAuthToken({
					readFromStdin: async () => "stdin-token",
				}),
			/agentAuthToken is required/,
		);
	});

	it("resolveAgentAuthToken includes migration hint for solpay in error messages", async () => {
		const { resolveAgentAuthToken } = await import("../src/lib/agent-auth.js");

		await assert.rejects(
			() =>
				resolveAgentAuthToken({
					cliToken: "argv-token",
					readFromStdin: async () => "stdin-token",
				}),
			/solpay config agent-auth set/,
		);
	});
});
