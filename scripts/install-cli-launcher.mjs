#!/usr/bin/env node
/**
 * Install the `solpay` CLI launcher (TypeScript entrypoint).
 * Creates a symlink or wrapper script in ~/.solpay/bin.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";

const projectRoot = path.resolve(import.meta.dirname, "..");
const cliPath = path.join(projectRoot, "dist", "cli.cjs");
const installDir = path.join(os.homedir(), ".solpay", "bin");
const launcherPath = path.join(installDir, process.platform === "win32" ? "solpay.cmd" : "solpay");

fs.mkdirSync(installDir, { recursive: true });

if (process.platform === "win32") {
	// Windows batch file wrapper
	const content = `@echo off\r\nnode "${cliPath}" %*\r\n`;
	fs.writeFileSync(launcherPath, content);
} else {
	// Unix shell script wrapper
	const content = `#!/bin/sh\nexec node "${cliPath}" "$@"\n`;
	fs.writeFileSync(launcherPath, content, { mode: 0o755 });
}

console.log(`CLI launcher installed: ${launcherPath}`);
console.log("Make sure", installDir, "is in your PATH.");
