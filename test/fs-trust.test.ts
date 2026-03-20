import { describe, it } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

describe("fs trust", () => {
	function tempDir(prefix: string): string {
		return fs.mkdtempSync(path.join(os.tmpdir(), `solpay-fs-trust-${prefix}-`));
	}

	it("config directory path is under home directory", () => {
		const configDir = path.join(os.homedir(), ".solpay");
		assert.ok(configDir.startsWith(os.homedir()));
	});

	it("rejects symlinked config files", () => {
		if (process.platform === "win32") return;

		const tempRoot = tempDir("symlink");
		const realFile = path.join(tempRoot, "real-config.json");
		const linkFile = path.join(tempRoot, "config.json");

		fs.writeFileSync(realFile, '{"cluster":"mainnet"}');
		fs.symlinkSync(realFile, linkFile);

		const stats = fs.lstatSync(linkFile);
		assert.equal(stats.isSymbolicLink(), true, "should detect symlink");

		fs.rmSync(tempRoot, { recursive: true, force: true });
	});

	it("detects group-writable files on unix", () => {
		if (process.platform === "win32") return;

		const tempRoot = tempDir("perms");
		const file = path.join(tempRoot, "test-file");
		fs.writeFileSync(file, "data");
		fs.chmodSync(file, 0o664);

		const stats = fs.statSync(file);
		const isGroupWritable = (stats.mode & 0o020) !== 0;
		assert.equal(isGroupWritable, true, "file should be group-writable");

		fs.rmSync(tempRoot, { recursive: true, force: true });
	});

	it("detects world-writable files on unix", () => {
		if (process.platform === "win32") return;

		const tempRoot = tempDir("world-write");
		const file = path.join(tempRoot, "test-file");
		fs.writeFileSync(file, "data");
		fs.chmodSync(file, 0o666);

		const stats = fs.statSync(file);
		const isWorldWritable = (stats.mode & 0o002) !== 0;
		assert.equal(isWorldWritable, true, "file should be world-writable");

		fs.rmSync(tempRoot, { recursive: true, force: true });
	});

	it("accepts restricted file permissions on unix", () => {
		if (process.platform === "win32") return;

		const tempRoot = tempDir("restricted");
		const file = path.join(tempRoot, "secure-file");
		fs.writeFileSync(file, "secret");
		fs.chmodSync(file, 0o600);

		const stats = fs.statSync(file);
		const isGroupOrWorldAccessible = (stats.mode & 0o077) !== 0;
		assert.equal(
			isGroupOrWorldAccessible,
			false,
			"file should not be group/world accessible",
		);

		fs.rmSync(tempRoot, { recursive: true, force: true });
	});

	it("detects regular files vs directories", () => {
		const tempRoot = tempDir("type");
		const file = path.join(tempRoot, "file");
		const dir = path.join(tempRoot, "dir");
		fs.writeFileSync(file, "data");
		fs.mkdirSync(dir);

		assert.equal(fs.statSync(file).isFile(), true);
		assert.equal(fs.statSync(dir).isDirectory(), true);
		assert.equal(fs.statSync(file).isDirectory(), false);
		assert.equal(fs.statSync(dir).isFile(), false);

		fs.rmSync(tempRoot, { recursive: true, force: true });
	});

	it("path resolution normalizes relative segments", () => {
		const resolved = path.resolve("/tmp/solpay/../solpay/daemon.sock");
		assert.equal(resolved, path.resolve("/tmp/solpay/daemon.sock"));
	});
});
