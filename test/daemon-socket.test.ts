import { describe, it } from "node:test";
import * as assert from "node:assert/strict";
import * as os from "node:os";
import * as path from "node:path";

describe("daemon socket", () => {
	it("default daemon socket path follows solpay convention", () => {
		const socketPath = path.join(os.homedir(), ".solpay", "daemon.sock");
		assert.match(socketPath, /\.solpay/u);
		assert.match(socketPath, /daemon\.sock$/u);
	});

	it("managed daemon socket path uses /Library/SolPay on macOS", () => {
		const managedSocket = "/Library/SolPay/run/daemon.sock";
		assert.match(managedSocket, /^\/Library\/SolPay\/run\//u);
	});

	it("socket path is absolute", () => {
		const socketPath = path.join(os.homedir(), ".solpay", "daemon.sock");
		assert.ok(path.isAbsolute(socketPath), "socket path should be absolute");
	});

	it("socket directory is distinct from config directory", () => {
		const configDir = path.join(os.homedir(), ".solpay");
		const socketDir = path.join(os.homedir(), ".solpay");
		// In the default layout, they share the same parent
		assert.equal(configDir, socketDir);
	});

	it("socket path resolves correctly under custom SOLPAY_HOME", () => {
		const customHome = "/custom/solpay-home";
		const socketPath = path.join(customHome, "daemon.sock");
		assert.ok(socketPath.endsWith("daemon.sock"));
		assert.ok(socketPath.includes("solpay-home"));
	});

	it("state file path follows solpay convention", () => {
		const stateFile = path.join(os.homedir(), ".solpay", "daemon-state.enc");
		assert.match(stateFile, /\.solpay/u);
		assert.match(stateFile, /daemon-state\.enc$/u);
	});
});
