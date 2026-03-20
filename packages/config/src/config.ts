import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { BUILTIN_CLUSTERS, BUILTIN_TOKENS } from "./builtins.js";

export interface TokenPolicy {
	perTx?: number;
	daily?: number;
	weekly?: number;
}

export interface TokenConfig {
	mint: string;
	decimals: number;
	policy?: TokenPolicy;
}

export interface ManualApprovalRule {
	token: string;
	minAmount: number;
	maxAmount: number;
	recipients: string[];
}

export interface SolpayConfig {
	cluster: string;
	rpcUrl: string;
	tokens: Record<string, TokenConfig>;
	manualApproval: ManualApprovalRule[];
	destinationOverrides: Array<{
		recipient: string;
		token: string;
		perTxMax?: number;
		dailyMax?: number;
		weeklyMax?: number;
	}>;
}

function configDir(): string {
	return path.join(os.homedir(), ".solpay");
}

function configPath(): string {
	return path.join(configDir(), "config.json");
}

export function defaultConfig(): SolpayConfig {
	const mainnet = BUILTIN_CLUSTERS.find((c) => c.key === "mainnet")!;
	const tokens: Record<string, TokenConfig> = {};

	for (const t of BUILTIN_TOKENS) {
		if (t.key === "sol") continue;
		tokens[t.key] = {
			mint: t.mint,
			decimals: t.decimals,
		};
	}

	return {
		cluster: mainnet.key,
		rpcUrl: mainnet.rpcUrl,
		tokens,
		manualApproval: [],
		destinationOverrides: [],
	};
}

export function loadConfig(): SolpayConfig {
	const p = configPath();
	if (!fs.existsSync(p)) {
		return defaultConfig();
	}
	const raw = fs.readFileSync(p, "utf-8");
	return { ...defaultConfig(), ...JSON.parse(raw) };
}

export function saveConfig(config: SolpayConfig): void {
	const dir = configDir();
	if (!fs.existsSync(dir)) {
		fs.mkdirSync(dir, { recursive: true });
	}
	fs.writeFileSync(configPath(), JSON.stringify(config, null, 2) + "\n");
}
