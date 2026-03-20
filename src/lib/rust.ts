/**
 * Helpers for spawning Rust binaries (solpay-daemon, solpay-admin, solpay-agent).
 */
import { spawn, type SpawnOptions } from "node:child_process";
import * as path from "node:path";
import * as fs from "node:fs";
import * as os from "node:os";

/** Find the path to a Rust binary, checking common locations. */
export function findRustBinary(name: string): string | null {
	const candidates = [
		// Development: cargo target directory
		path.join(process.cwd(), "target", "debug", name),
		path.join(process.cwd(), "target", "release", name),
		// Installed globally
		path.join(os.homedir(), ".cargo", "bin", name),
		// System PATH (let the shell resolve it)
	];

	// Add .exe suffix on Windows
	const suffix = process.platform === "win32" ? ".exe" : "";

	for (const candidate of candidates) {
		const full = candidate + suffix;
		if (fs.existsSync(full)) {
			return full;
		}
	}

	// Fall back to PATH lookup
	return name;
}

/** Options for spawnRustBinary beyond standard SpawnOptions. */
export interface SpawnRustBinaryOptions extends SpawnOptions {
	/** If provided, this string is written to the child's stdin and then stdin is closed. */
	stdinData?: string;
}

/** Spawn a Rust binary and capture its output. */
export async function spawnRustBinary(
	name: string,
	args: string[],
	options?: SpawnRustBinaryOptions,
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
	const binPath = findRustBinary(name);
	if (!binPath) {
		throw new Error(`Rust binary '${name}' not found. Run 'cargo build' first.`);
	}

	const { stdinData, ...spawnOpts } = options ?? {};

	return new Promise((resolve, reject) => {
		const child = spawn(binPath, args, {
			stdio: ["pipe", "pipe", "pipe"],
			...spawnOpts,
		});

		let stdout = "";
		let stderr = "";

		child.stdout?.on("data", (data: Buffer) => {
			stdout += data.toString();
		});

		child.stderr?.on("data", (data: Buffer) => {
			stderr += data.toString();
		});

		// Write to stdin if data was provided, then close the stream
		if (stdinData != null && child.stdin) {
			child.stdin.write(stdinData, () => {
				child.stdin!.end();
			});
		} else if (child.stdin) {
			child.stdin.end();
		}

		child.on("error", reject);

		child.on("close", (code) => {
			resolve({ stdout, stderr, exitCode: code ?? 1 });
		});
	});
}
