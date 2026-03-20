/**
 * Status and repair command registration — registers `solpay status` and
 * `solpay repair` subcommands with detailed health checks.
 *
 * Solana version: checks cluster connectivity, wallet state, daemon health,
 * and token configuration instead of EVM chain/wallet state.
 */

import type { Command } from "commander";
import { loadConfig } from "../../packages/config/src/config.js";
import { readWalletState, walletStatePath } from "./wallet-state.js";
import { spawnRustBinary } from "./rust.js";

interface CliOutputOptions {
  asJson: boolean;
}

interface StatusCheckResult {
  cluster: string;
  rpcUrl: string;
  rpcConnected: boolean;
  solanaVersion: string | null;
  walletInitialized: boolean;
  walletPubkey: string | null;
  walletStatePath: string;
  daemonRunning: boolean;
  configuredTokens: string[];
  warnings: string[];
  errors: string[];
}

interface RepairResult {
  before: StatusCheckResult;
  actions: string[];
  after: StatusCheckResult;
}

export interface StatusCommandDeps {
  getWalletStatus?: () => Promise<StatusCheckResult>;
  print?: (payload: unknown, options: CliOutputOptions) => void;
  setExitCode?: (code: number) => void;
}

export interface RepairCommandDeps {
  repairWalletState?: () => Promise<RepairResult>;
  print?: (payload: unknown, options: CliOutputOptions) => void;
  setExitCode?: (code: number) => void;
}

function defaultPrint(payload: unknown, options: CliOutputOptions): void {
  if (options.asJson) {
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    return;
  }
  process.stdout.write(`${String(payload)}\n`);
}

function defaultSetExitCode(code: number): void {
  process.exitCode = code;
}

async function defaultGetWalletStatus(): Promise<StatusCheckResult> {
  const config = loadConfig();
  const wallet = readWalletState();
  const warnings: string[] = [];
  const errors: string[] = [];

  let rpcConnected = false;
  let solanaVersion: string | null = null;

  try {
    // Dynamic import to avoid hard dependency on rpc package at module load
    const { SolanaRpc } = await import("../../packages/rpc/src/rpc.js");
    const rpc = new SolanaRpc(config.rpcUrl);
    const conn = rpc.getConnection();
    const version = await conn.getVersion();
    rpcConnected = true;
    solanaVersion = version["solana-core"] ?? null;
  } catch {
    errors.push("RPC endpoint is unreachable");
  }

  if (!wallet) {
    warnings.push("Wallet is not initialized. Run 'solpay admin setup' to create a wallet.");
  }

  // Check daemon via Rust binary
  let daemonRunning = false;
  try {
    const result = await spawnRustBinary("solpay-daemon", ["--health-check"]);
    daemonRunning = result.exitCode === 0;
  } catch {
    // Daemon binary not found or not responding
  }

  if (!daemonRunning) {
    warnings.push("Daemon is not running. Start it with the launchd service or manually.");
  }

  const configuredTokens = Object.keys(config.tokens);
  if (configuredTokens.length === 0) {
    warnings.push("No tokens configured.");
  }

  return {
    cluster: config.cluster,
    rpcUrl: config.rpcUrl,
    rpcConnected,
    solanaVersion,
    walletInitialized: wallet !== null,
    walletPubkey: wallet?.pubkey ?? null,
    walletStatePath: walletStatePath(),
    daemonRunning,
    configuredTokens,
    warnings,
    errors,
  };
}

function resolveStatusExitCode(
  result: StatusCheckResult,
  options?: { strict?: boolean },
): number {
  if (result.errors.length > 0) {
    return 2;
  }
  if (options?.strict && result.warnings.length > 0) {
    return 1;
  }
  return 0;
}

function formatStatusText(result: StatusCheckResult): string {
  const lines = [
    "AgentPay Solana Status",
    `  Cluster:    ${result.cluster}`,
    `  RPC URL:    ${result.rpcUrl}`,
    `  RPC:        ${result.rpcConnected ? "connected" : "disconnected"}`,
    result.solanaVersion ? `  Solana:     ${result.solanaVersion}` : null,
    `  Wallet:     ${result.walletInitialized ? "initialized" : "not initialized"}`,
    result.walletPubkey ? `  Address:    ${result.walletPubkey}` : null,
    `  Daemon:     ${result.daemonRunning ? "running" : "not running"}`,
    `  Tokens:     ${result.configuredTokens.join(", ") || "none"}`,
  ];

  if (result.warnings.length > 0) {
    lines.push("");
    lines.push("Warnings:");
    for (const warning of result.warnings) {
      lines.push(`  - ${warning}`);
    }
  }

  if (result.errors.length > 0) {
    lines.push("");
    lines.push("Errors:");
    for (const error of result.errors) {
      lines.push(`  - ${error}`);
    }
  }

  return lines.filter((line): line is string => line !== null).join("\n");
}

async function defaultRepairWalletState(): Promise<RepairResult> {
  const before = await defaultGetWalletStatus();
  const actions: string[] = [];

  // Attempt daemon repair via Rust binary
  try {
    const result = await spawnRustBinary("solpay-admin", ["repair"]);
    if (result.exitCode === 0) {
      actions.push("Ran daemon repair");
    } else if (result.stderr) {
      actions.push(`Repair attempted but returned: ${result.stderr.trim()}`);
    }
  } catch {
    actions.push("Could not reach solpay-admin binary for repair");
  }

  const after = await defaultGetWalletStatus();

  return { before, actions, after };
}

function formatRepairText(result: RepairResult): string {
  const lines = ["AgentPay Solana Repair"];

  if (result.actions.length > 0) {
    lines.push("");
    lines.push("Actions taken:");
    for (const action of result.actions) {
      lines.push(`  - ${action}`);
    }
  } else {
    lines.push("  No actions required.");
  }

  lines.push("");
  lines.push("Current Status:");
  lines.push(formatStatusText(result.after));

  return lines.join("\n");
}

export function registerStatusCommand(program: Command, deps: StatusCommandDeps = {}): Command {
  const loadStatus = deps.getWalletStatus ?? defaultGetWalletStatus;
  const print = deps.print ?? defaultPrint;
  const setExitCode = deps.setExitCode ?? defaultSetExitCode;

  return program
    .command("status")
    .description("Inspect wallet security, daemon, and credential health")
    .option("--strict", "Exit with status 1 when warnings are present", false)
    .option("--json", "Print JSON output", false)
    .action(async (options) => {
      const result = await loadStatus();
      print(options.json ? result : formatStatusText(result), {
        asJson: options.json,
      });
      setExitCode(resolveStatusExitCode(result, { strict: options.strict }));
    });
}

export function registerRepairCommand(program: Command, deps: RepairCommandDeps = {}): Command {
  const runRepair = deps.repairWalletState ?? defaultRepairWalletState;
  const print = deps.print ?? defaultPrint;
  const setExitCode = deps.setExitCode ?? defaultSetExitCode;

  return program
    .command("repair")
    .description("Repair local wallet issues and clean stale artifacts")
    .option("--strict", "Exit with status 1 when warnings remain after repair", false)
    .option("--json", "Print JSON output", false)
    .action(async (options) => {
      const result = await runRepair();
      print(options.json ? result : formatRepairText(result), {
        asJson: options.json,
      });
      setExitCode(
        resolveStatusExitCode(result.after, { strict: options.strict }),
      );
    });
}
