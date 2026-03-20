#!/usr/bin/env node
/**
 * Build a self-contained installer bundle.
 * Bundles pre-built Rust binaries + TypeScript CLI into a tarball.
 */
import { execSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

const projectRoot = path.resolve(import.meta.dirname, "..");

console.log("Building installer bundle...");

// 1. Build TypeScript
console.log("  Building TypeScript...");
execSync("npx tsup", { cwd: projectRoot, stdio: "inherit" });

// 2. Build Rust (release)
console.log("  Building Rust binaries...");
execSync("cargo build --workspace --release", { cwd: projectRoot, stdio: "inherit" });

// 3. Create bundle directory
const bundleDir = path.join(projectRoot, "bundle");
fs.mkdirSync(bundleDir, { recursive: true });

console.log("  Bundle directory:", bundleDir);
console.log("  TODO: Create tarball with binaries + dist/ + installer.sh");
console.log("\nBundle build complete (scaffold).");
