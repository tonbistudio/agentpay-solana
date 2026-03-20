#!/usr/bin/env node
/**
 * Build and install Rust binaries from the workspace.
 * Builds in release mode and copies to a known location.
 */
import { execSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";

const BINARIES = ["solpay-daemon", "solpay-system-keychain", "vault-cli-admin", "vault-cli-agent"];

const projectRoot = path.resolve(import.meta.dirname, "..");
const targetDir = path.join(projectRoot, "target", "release");
const installDir = path.join(os.homedir(), ".solpay", "bin");

console.log("Building Rust binaries (release mode)...");
try {
	execSync("cargo build --workspace --release", {
		cwd: projectRoot,
		stdio: "inherit",
	});
} catch (err) {
	console.error("Cargo build failed:", err.message);
	process.exit(1);
}

// Create install directory
fs.mkdirSync(installDir, { recursive: true });

const ext = process.platform === "win32" ? ".exe" : "";
for (const bin of BINARIES) {
	const src = path.join(targetDir, bin + ext);
	const dst = path.join(installDir, bin + ext);

	if (fs.existsSync(src)) {
		fs.copyFileSync(src, dst);
		if (process.platform !== "win32") {
			fs.chmodSync(dst, 0o755);
		}
		console.log(`  Installed: ${dst}`);
	} else {
		console.warn(`  Not found: ${src}`);
	}
}

console.log("\nRust binaries installed to:", installDir);
console.log("Add to PATH:", installDir);
