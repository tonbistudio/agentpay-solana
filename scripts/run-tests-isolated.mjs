#!/usr/bin/env node
/**
 * Run all tests in isolated mode (separate processes per crate/package).
 */
import { execSync } from "node:child_process";
import * as path from "node:path";

const projectRoot = path.resolve(import.meta.dirname, "..");

console.log("=== Rust Tests ===");
try {
	execSync("cargo test --workspace", { cwd: projectRoot, stdio: "inherit" });
	console.log("Rust tests: PASS\n");
} catch {
	console.error("Rust tests: FAIL\n");
	process.exit(1);
}

console.log("=== TypeScript Tests ===");
try {
	execSync("node scripts/run-ts-tests.mjs", { cwd: projectRoot, stdio: "inherit" });
	console.log("TypeScript tests: PASS\n");
} catch {
	console.error("TypeScript tests: FAIL\n");
	process.exit(1);
}

console.log("All tests passed.");
