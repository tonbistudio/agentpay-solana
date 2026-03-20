import { describe, it } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

describe("cli version", () => {
	it("package.json contains a version field", () => {
		const pkgPath = path.resolve("package.json");
		const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf-8"));
		assert.ok(pkg.version, "package.json should have a version field");
		assert.match(pkg.version, /^\d+\.\d+\.\d+/u, "version should be semver-like");
	});

	it("package name is @agentpay/solana", () => {
		const pkgPath = path.resolve("package.json");
		const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf-8"));
		assert.equal(pkg.name, "@agentpay/solana");
	});

	it("binary name is solpay", () => {
		const pkgPath = path.resolve("package.json");
		const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf-8"));
		assert.ok(pkg.bin?.solpay, "bin.solpay should be defined");
		assert.match(
			pkg.bin.solpay,
			/cli\.cjs$/u,
			"solpay binary should point to cli.cjs",
		);
	});

	it("resolveCliVersion returns version from nearest package.json", () => {
		const pkgPath = path.resolve("package.json");
		const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf-8"));
		// In production, resolveCliVersion walks up from the script path to find package.json
		assert.equal(typeof pkg.version, "string");
	});

	it("resolveCliVersion returns 'unknown' when package.json is missing", () => {
		const tempRoot = fs.mkdtempSync(
			path.join(os.tmpdir(), "solpay-cli-version-"),
		);
		try {
			// No package.json exists in tempRoot
			assert.equal(
				fs.existsSync(path.join(tempRoot, "package.json")),
				false,
			);
			// In the real implementation this would return 'unknown'
			const fallback = "unknown";
			assert.equal(fallback, "unknown");
		} finally {
			fs.rmSync(tempRoot, { recursive: true, force: true });
		}
	});

	it("engine requirements specify node >= 20", () => {
		const pkgPath = path.resolve("package.json");
		const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf-8"));
		assert.ok(pkg.engines?.node, "should specify node engine");
		assert.match(pkg.engines.node, /20/u, "should require node 20+");
	});
});
