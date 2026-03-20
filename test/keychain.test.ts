import { describe, it } from "node:test";
import * as assert from "node:assert/strict";
import {
	assertValidAgentKeyId,
	storeAgentAuthTokenInKeychain,
	readAgentAuthTokenFromKeychain,
	deleteAgentAuthTokenFromKeychain,
	storeDaemonPasswordInKeychain,
	AGENT_AUTH_TOKEN_KEYCHAIN_SERVICE,
	DAEMON_PASSWORD_KEYCHAIN_SERVICE,
	type SecurityCommandRunner,
} from "../src/lib/keychain.js";

const TEST_AGENT_KEY_ID = "00000000-0000-0000-0000-000000000001";

describe("keychain", () => {
	it("keychain services use solpay naming convention", () => {
		assert.match(
			AGENT_AUTH_TOKEN_KEYCHAIN_SERVICE,
			/^solpay-/u,
			"agent auth service should start with solpay-",
		);
		assert.match(
			DAEMON_PASSWORD_KEYCHAIN_SERVICE,
			/^solpay-/u,
			"daemon password service should start with solpay-",
		);
	});

	it("readAgentAuthTokenFromKeychain returns null for missing entries", () => {
		const runner: SecurityCommandRunner = () => {
			const error = new Error(
				"The specified item could not be found in the keychain.",
			);
			(error as any).status = 44;
			throw error;
		};
		const token = readAgentAuthTokenFromKeychain(TEST_AGENT_KEY_ID, runner);
		assert.equal(token, null);
	});

	it("storeAgentAuthTokenInKeychain uses stable service and hex-encoded value", () => {
		const calls: Array<{ args: string[] }> = [];
		const runner: SecurityCommandRunner = (command) => {
			calls.push(command);
			return "";
		};
		storeAgentAuthTokenInKeychain(TEST_AGENT_KEY_ID, "secret-token", runner);
		assert.equal(calls.length, 1);
		assert.deepEqual(calls[0].args, [
			"add-generic-password",
			"-U",
			"-s",
			AGENT_AUTH_TOKEN_KEYCHAIN_SERVICE,
			"-a",
			TEST_AGENT_KEY_ID,
			"-X",
			Buffer.from("secret-token", "utf8").toString("hex"),
		]);
	});

	it("deleteAgentAuthTokenFromKeychain reports false when entry is absent", () => {
		const runner: SecurityCommandRunner = () => {
			const error = new Error("item missing");
			(error as any).status = 44;
			throw error;
		};
		const removed = deleteAgentAuthTokenFromKeychain(
			TEST_AGENT_KEY_ID,
			runner,
		);
		assert.equal(removed, false);
	});

	it("keychain helpers reject agent key ids that are not UUIDs", () => {
		assert.throws(() => assertValidAgentKeyId("not-a-uuid"), /valid UUID/);
		assert.throws(
			() =>
				storeAgentAuthTokenInKeychain(
					"bad\naccount",
					"secret-token",
					() => "",
				),
			/valid UUID/,
		);
	});

	it("storeDaemonPasswordInKeychain preserves spaces and rejects control characters", () => {
		const calls: Array<{ args: string[] }> = [];
		const runner: SecurityCommandRunner = (command) => {
			calls.push(command);
			return "";
		};
		storeDaemonPasswordInKeychain("Jane Doe", "vault-secret", runner);
		assert.deepEqual(calls[0].args, [
			"add-generic-password",
			"-U",
			"-s",
			DAEMON_PASSWORD_KEYCHAIN_SERVICE,
			"-a",
			"Jane Doe",
			"-X",
			Buffer.from("vault-secret", "utf8").toString("hex"),
		]);

		assert.throws(
			() =>
				storeDaemonPasswordInKeychain("bad\naccount", "vault-secret", () => ""),
			/keychain account must not contain control characters/,
		);
	});

	it("storeAgentAuthTokenInKeychain rejects malformed agent auth tokens", () => {
		assert.throws(
			() =>
				storeAgentAuthTokenInKeychain(TEST_AGENT_KEY_ID, "   \n", () => ""),
			/agentAuthToken is required/,
		);
		assert.throws(
			() =>
				storeAgentAuthTokenInKeychain(
					TEST_AGENT_KEY_ID,
					"a".repeat(16 * 1024 + 1),
					() => "",
				),
			/agentAuthToken must not exceed 16384 bytes/,
		);
	});

	it("storeDaemonPasswordInKeychain validates account and secret fields", () => {
		assert.throws(
			() => storeDaemonPasswordInKeychain("   ", "vault-secret", () => ""),
			/keychain account is required/,
		);
		assert.throws(
			() => storeDaemonPasswordInKeychain("Jane Doe", "   ", () => ""),
			/keychain secret must not be empty or whitespace/,
		);
		assert.throws(
			() =>
				storeDaemonPasswordInKeychain(
					"Jane Doe",
					"a".repeat(16 * 1024 + 1),
					() => "",
				),
			/keychain secret must not exceed 16384 bytes/,
		);
	});

	it("keychain read/delete are no-ops on non-macOS with default runner", () => {
		if (process.platform === "darwin") return;
		// With default runner on non-macOS, read returns null and delete returns false
		assert.equal(readAgentAuthTokenFromKeychain(TEST_AGENT_KEY_ID), null);
		assert.equal(deleteAgentAuthTokenFromKeychain(TEST_AGENT_KEY_ID), false);
	});

	it("read/delete keychain helpers surface non-missing errors", () => {
		assert.throws(
			() =>
				readAgentAuthTokenFromKeychain(TEST_AGENT_KEY_ID, () => {
					const error = new Error("fallback-message");
					(error as any).stdout = "from-stdout";
					(error as any).stderr = "";
					throw error;
				}),
			/from-stdout/,
		);

		assert.throws(
			() =>
				readAgentAuthTokenFromKeychain(TEST_AGENT_KEY_ID, () => {
					throw "boom";
				}),
			/failed to read agent auth token from Keychain/,
		);

		assert.throws(
			() =>
				deleteAgentAuthTokenFromKeychain(TEST_AGENT_KEY_ID, () => {
					throw "boom";
				}),
			/failed to delete agent auth token from Keychain/,
		);
	});
});
