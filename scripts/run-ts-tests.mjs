#!/usr/bin/env node
/**
 * Run TypeScript integration tests using Node.js built-in test runner.
 */
import { execSync } from "node:child_process";
import * as path from "node:path";
import * as fs from "node:fs";

const projectRoot = path.resolve(import.meta.dirname, "..");
const testDir = path.join(projectRoot, "test");

if (!fs.existsSync(testDir)) {
	console.log("No test directory found, skipping TS tests.");
	process.exit(0);
}

const testFiles = fs
	.readdirSync(testDir)
	.filter((f) => f.endsWith(".test.ts") || f.endsWith(".test.mjs"));

if (testFiles.length === 0) {
	console.log("No test files found, skipping.");
	process.exit(0);
}

console.log(`Running ${testFiles.length} test file(s)...`);
execSync(
	`node --import tsx --test ${testFiles.map((f) => `test/${f}`).join(" ")}`,
	{ cwd: projectRoot, stdio: "inherit" },
);
