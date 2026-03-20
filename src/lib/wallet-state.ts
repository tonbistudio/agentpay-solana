/**
 * Shared wallet state reader — reads the wallet pubkey and cluster from
 * ~/.solpay/wallet.json (written by the daemon after setup).
 *
 * Used by wallet.ts, balance.ts, and transfer.ts to auto-detect the active wallet.
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

export interface WalletState {
	pubkey: string;
	cluster: string;
}

const WALLET_STATE_PATH = path.join(os.homedir(), ".solpay", "wallet.json");

/**
 * Read the wallet state file.
 * Returns null if the file doesn't exist or is malformed.
 */
export function readWalletState(): WalletState | null {
	try {
		if (!fs.existsSync(WALLET_STATE_PATH)) {
			return null;
		}
		const raw = fs.readFileSync(WALLET_STATE_PATH, "utf-8");
		const parsed = JSON.parse(raw);

		if (typeof parsed.pubkey !== "string" || parsed.pubkey.length === 0) {
			return null;
		}

		return {
			pubkey: parsed.pubkey,
			cluster: parsed.cluster ?? "mainnet",
		};
	} catch {
		return null;
	}
}

/**
 * Require wallet state — exits with a helpful message if not found.
 */
export function requireWalletState(): WalletState {
	const state = readWalletState();
	if (!state) {
		console.error(
			"No wallet found. Run 'solpay admin setup' to create a wallet,",
		);
		console.error(
			`or ensure ${WALLET_STATE_PATH} exists with { "pubkey": "...", "cluster": "..." }.`,
		);
		process.exit(1);
	}
	return state;
}

/** Return the path to the wallet state file (for diagnostics). */
export function walletStatePath(): string {
	return WALLET_STATE_PATH;
}
