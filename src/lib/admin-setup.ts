/**
 * Admin setup — complete wallet and daemon setup flow for Solana.
 *
 * Ported from the EVM SDK's admin-setup.ts. Handles:
 * - Vault password collection (stdin, env, TTY prompt)
 * - Overwrite confirmation for existing wallets
 * - Daemon installation via launchd (macOS) or systemd (Linux)
 * - Wallet bootstrap via Rust binary
 * - Agent token import and config persistence
 * - Wallet backup export
 * - Admin TUI passthrough
 * - Token policy management
 * - Manual approval management
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { type Command } from "commander";
import {
  loadConfig,
  saveConfig,
  defaultConfig,
  type SolpayConfig,
} from "../../packages/config/src/config.js";
import { BUILTIN_CLUSTERS } from "../../packages/config/src/builtins.js";
import { spawnRustBinary } from "./rust.js";
import { readWalletState } from "./wallet-state.js";
import { resolveCliClusterProfile } from "./network-selection.js";
import {
  LAUNCHD_LABEL,
  LAUNCHD_INSTALL_SCRIPT_NAME,
  LAUNCHD_RUNNER_SCRIPT_NAME,
  resolveLaunchDaemonHelperScriptPath,
} from "./launchd-assets.js";

const DEFAULT_MANAGED_BIN_DIR = path.join(os.homedir(), ".solpay", "bin");
const DEFAULT_DAEMON_SOCKET = path.join(os.homedir(), ".solpay", "run", "daemon.sock");
const DEFAULT_STATE_FILE = path.join(os.homedir(), ".solpay", "state", "daemon-state.enc");
const MAX_SECRET_STDIN_BYTES = 16 * 1024;
const SPINNER_FRAMES = ["|", "/", "-", "\\"];
const REDACTED_SECRET_PLACEHOLDER = "<redacted>";

interface ProgressHandle {
  succeed(message?: string): void;
  fail(message?: string): void;
  info(message?: string): void;
}

interface AdminSetupOptions {
  vaultPassword?: string;
  vaultPasswordStdin?: boolean;
  nonInteractive?: boolean;
  plan?: boolean;
  yes?: boolean;
  reuseExistingWallet?: boolean;
  restoreWalletFrom?: string;
  backupOutput?: string;
  backupOverwrite?: boolean;
  printAgentAuthToken?: boolean;
  daemonSocket?: string;
  perTxMax?: string;
  dailyMax?: string;
  weeklyMax?: string;
  token: string[];
  allowNativeSol?: boolean;
  cluster?: string;
  rpcUrl?: string;
  recipient?: string;
  attachPolicyId: string[];
  attachBootstrapPolicies?: boolean;
  bootstrapOutput?: string;
  deleteBootstrapOutput?: boolean;
  json?: boolean;
}

export interface ExistingWalletSetupTarget {
  pubkey?: string;
  agentKeyId?: string;
  hasLegacyAgentAuthToken: boolean;
}

export interface AdminSetupPlan {
  command: "setup";
  mode: "plan";
  daemon: {
    label: string;
    socket: string;
    stateFile: string;
    installReady: boolean;
    installError: string | null;
  };
  existingWallet: ExistingWalletSetupTarget | null;
  overwrite: {
    required: boolean;
    requiresYesInNonInteractive: boolean;
  };
  cluster: string;
  rpcUrl: string;
}

function validateSecret(value: string, label: string): string {
  if (Buffer.byteLength(value, "utf8") > MAX_SECRET_STDIN_BYTES) {
    throw new Error(`${label} must not exceed ${MAX_SECRET_STDIN_BYTES} bytes`);
  }
  if (!value.trim()) {
    throw new Error(`${label} must not be empty or whitespace`);
  }
  return value;
}

async function readTrimmedStdin(label: string): Promise<string> {
  process.stdin.setEncoding("utf8");
  let raw = "";
  for await (const chunk of process.stdin) {
    raw += chunk;
    if (Buffer.byteLength(raw, "utf8") > MAX_SECRET_STDIN_BYTES) {
      throw new Error(`${label} must not exceed ${MAX_SECRET_STDIN_BYTES} bytes`);
    }
  }
  return validateSecret(raw.replace(/[\r\n]+$/u, ""), label);
}

async function promptHiddenTty(query: string, nonInteractiveError: string): Promise<string> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error(nonInteractiveError);
  }

  return new Promise<string>((resolve, reject) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
    });
    // Disable echo for password input
    const stdin = process.stdin as NodeJS.ReadStream & { setRawMode?: (mode: boolean) => void };
    stdin.setRawMode?.(true);

    rl.question(query, (answer) => {
      stdin.setRawMode?.(false);
      rl.close();
      process.stdout.write("\n");
      try {
        resolve(validateSecret(answer, "vault password"));
      } catch (error) {
        reject(error);
      }
    });
  });
}

async function promptVisible(query: string, nonInteractiveError: string): Promise<string> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error(nonInteractiveError);
  }

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: true,
  });

  const answer = await new Promise<string>((resolve) => {
    rl.question(query, resolve);
  });
  rl.close();
  return answer.trim();
}

async function promptConfirmedVaultPassword(): Promise<string> {
  const first = await promptHiddenTty(
    "Vault password (input hidden): ",
    "vault password is required; use --vault-password-stdin",
  );
  const second = await promptHiddenTty(
    "Confirm vault password: ",
    "vault password confirmation is required",
  );
  if (first !== second) {
    throw new Error("vault passwords did not match");
  }
  return first;
}

export function resolveExistingWalletSetupTarget(): ExistingWalletSetupTarget | null {
  const wallet = readWalletState();
  if (!wallet) {
    return null;
  }

  return {
    pubkey: wallet.pubkey || undefined,
    hasLegacyAgentAuthToken: false,
  };
}

export async function confirmAdminSetupOverwrite(
  options: Pick<AdminSetupOptions, "yes" | "nonInteractive" | "reuseExistingWallet">,
): Promise<void> {
  const existing = resolveExistingWalletSetupTarget();
  if (!existing || options.yes) {
    return;
  }
  if (options.nonInteractive) {
    throw new Error(
      options.reuseExistingWallet
        ? "`solpay admin setup --reuse-existing-wallet` would refresh the existing wallet metadata; rerun with --yes in non-interactive mode"
        : "`solpay admin setup` would overwrite the existing wallet; rerun with --yes in non-interactive mode",
    );
  }

  process.stderr.write(
    options.reuseExistingWallet
      ? "warning: admin setup will reuse the current vault and refresh the local wallet metadata.\n"
      : "warning: admin setup will overwrite the current local wallet metadata and agent credentials.\n",
  );
  if (existing.pubkey) {
    process.stderr.write(`current wallet: ${existing.pubkey}\n`);
  }

  const confirmationToken = options.reuseExistingWallet ? "REUSE" : "OVERWRITE";
  const confirmationPrompt = options.reuseExistingWallet
    ? "Type REUSE to reattach the current local vault: "
    : "Type OVERWRITE to replace the current local wallet: ";
  const confirmation = await promptVisible(
    confirmationPrompt,
    `\`solpay admin setup\` requires --yes in non-interactive environments when overwriting an existing wallet`,
  );
  if (confirmation !== confirmationToken) {
    throw new Error("admin setup aborted");
  }
}

export async function resolveAdminSetupVaultPassword(
  options: Pick<AdminSetupOptions, "vaultPassword" | "vaultPasswordStdin" | "nonInteractive">,
): Promise<string> {
  if (options.vaultPassword && options.vaultPasswordStdin) {
    throw new Error("--vault-password conflicts with --vault-password-stdin");
  }
  if (options.vaultPassword) {
    validateSecret(options.vaultPassword, "vault password");
    throw new Error(
      "insecure --vault-password is disabled; use --vault-password-stdin or a local TTY prompt",
    );
  }
  if (options.vaultPasswordStdin) {
    return readTrimmedStdin("vault password");
  }
  if (Object.hasOwn(process.env, "SOLPAY_VAULT_PASSWORD")) {
    validateSecret(process.env.SOLPAY_VAULT_PASSWORD ?? "", "vault password");
    throw new Error(
      "SOLPAY_VAULT_PASSWORD env var is disabled for security; use --vault-password-stdin or a local TTY prompt",
    );
  }
  if (options.nonInteractive) {
    throw new Error(
      "vault password is required in non-interactive mode; use --vault-password-stdin",
    );
  }
  return await promptConfirmedVaultPassword();
}

function resolveDaemonSocket(optionValue: string | undefined): string {
  return path.resolve(optionValue?.trim() || DEFAULT_DAEMON_SOCKET);
}

function resolveStateFile(): string {
  return path.resolve(DEFAULT_STATE_FILE);
}

function renderError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function createProgress(message: string, enabled = true): ProgressHandle {
  if (!enabled) {
    return {
      succeed() {},
      fail() {},
      info() {},
    };
  }

  if (!process.stderr.isTTY) {
    process.stderr.write(`==> ${message}\n`);
    return {
      succeed(finalMessage = message) {
        process.stderr.write(`OK ${finalMessage}\n`);
      },
      fail(finalMessage = `${message} failed`) {
        process.stderr.write(`FAIL ${finalMessage}\n`);
      },
      info(finalMessage = message) {
        process.stderr.write(`-- ${finalMessage}\n`);
      },
    };
  }

  let frameIndex = 0;
  const render = (prefix: string, currentMessage: string) => {
    process.stderr.write(`\r\u001b[2K${prefix} ${currentMessage}`);
  };

  render(SPINNER_FRAMES[frameIndex], message);
  const timer = setInterval(() => {
    frameIndex = (frameIndex + 1) % SPINNER_FRAMES.length;
    render(SPINNER_FRAMES[frameIndex], message);
  }, 100);

  const stop = (prefix: string, finalMessage: string) => {
    clearInterval(timer);
    render(prefix, finalMessage);
    process.stderr.write("\n");
  };

  return {
    succeed(finalMessage = message) {
      stop("OK", finalMessage);
    },
    fail(finalMessage = `${message} failed`) {
      stop("FAIL", finalMessage);
    },
    info(finalMessage = message) {
      stop("--", finalMessage);
    },
  };
}

export function createAdminSetupPlan(options: AdminSetupOptions): AdminSetupPlan {
  if (options.rpcUrl && !options.cluster) {
    throw new Error("--rpc-url requires --cluster");
  }

  const config = loadConfig();
  const daemonSocket = resolveDaemonSocket(options.daemonSocket);
  const stateFile = resolveStateFile();
  const existingWallet = resolveExistingWalletSetupTarget();

  let installReady = true;
  let installError: string | null = null;

  // Check daemon binary availability
  try {
    const binDir = DEFAULT_MANAGED_BIN_DIR;
    const daemonBin = path.join(
      binDir,
      `solpay-daemon${process.platform === "win32" ? ".exe" : ""}`,
    );
    if (!fs.existsSync(daemonBin)) {
      installReady = false;
      installError = `daemon binary not found at ${daemonBin}; run 'cargo build' or the installer`;
    }
  } catch (error) {
    installReady = false;
    installError = renderError(error);
  }

  return {
    command: "setup",
    mode: "plan",
    daemon: {
      label: LAUNCHD_LABEL,
      socket: daemonSocket,
      stateFile,
      installReady,
      installError,
    },
    existingWallet,
    overwrite: {
      required: existingWallet !== null,
      requiresYesInNonInteractive:
        existingWallet !== null && Boolean(options.nonInteractive) && !options.yes,
    },
    cluster: options.cluster ?? config.cluster,
    rpcUrl: options.rpcUrl ?? config.rpcUrl,
  };
}

export function formatAdminSetupPlanText(plan: AdminSetupPlan): string {
  const lines = [
    "Admin Setup Preview",
    `Daemon Install: ${plan.daemon.installReady ? "ready" : "blocked"}`,
    plan.daemon.installError ? `Install Error: ${plan.daemon.installError}` : null,
    `Daemon Socket: ${plan.daemon.socket}`,
    `State File: ${plan.daemon.stateFile}`,
    `Daemon Label: ${plan.daemon.label}`,
    "",
    "Existing Wallet",
    plan.existingWallet
      ? `- Pubkey: ${plan.existingWallet.pubkey ?? "unknown"}`
      : "- none",
    `Overwrite Confirmation Required: ${plan.overwrite.required ? "yes" : "no"}`,
    "",
    `Cluster: ${plan.cluster}`,
    `RPC URL: ${plan.rpcUrl}`,
  ];

  return lines.filter((line): line is string => line !== null).join("\n");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function prepareAdminCommandOutputPayload(
  payload: unknown,
  includeSecrets = false,
): unknown {
  if (!isRecord(payload)) {
    return payload;
  }

  const prepared = { ...payload };

  // Redact private key material
  for (const fieldName of ["vaultPrivateKey", "secretKey"] as const) {
    const value = prepared[fieldName];
    if (typeof value === "string" && (value as string).trim()) {
      prepared[fieldName] = REDACTED_SECRET_PLACEHOLDER;
    }
  }

  if (!includeSecrets) {
    for (const fieldName of ["agentAuthToken"] as const) {
      const value = prepared[fieldName];
      if (typeof value === "string" && (value as string).trim()) {
        prepared[fieldName] = REDACTED_SECRET_PLACEHOLDER;
      }
    }
  }

  return prepared;
}

export function formatAdminCommandOutput(
  payload: unknown,
  options: { includeSecrets?: boolean } = {},
): string {
  if (typeof payload === "string") {
    return payload;
  }

  const prepared = prepareAdminCommandOutputPayload(payload, options.includeSecrets ?? false);
  if (!isRecord(prepared)) {
    return JSON.stringify(prepared, null, 2);
  }

  const includeSecrets = options.includeSecrets ?? false;
  const pubkey = String(prepared.pubkey ?? prepared.walletPubkey ?? "").trim();
  const agentAuthToken = String(prepared.agentAuthToken ?? "").trim();
  const daemonSocket = String(prepared.daemonSocket ?? "").trim();
  const cluster = String(prepared.cluster ?? "unconfigured").trim();

  const lines = [
    prepared.command === "tui" ? "tui complete" : "setup complete",
    pubkey ? `wallet: ${pubkey}` : null,
    typeof prepared.vaultKeyId === "string" && prepared.vaultKeyId.trim()
      ? `vault key id: ${prepared.vaultKeyId}`
      : null,
    typeof prepared.agentKeyId === "string" && prepared.agentKeyId.trim()
      ? `agent key id: ${prepared.agentKeyId}`
      : null,
    daemonSocket ? `daemon socket: ${daemonSocket}` : null,
    `cluster: ${cluster}`,
    includeSecrets && agentAuthToken
      ? `agent auth token: ${agentAuthToken}`
      : null,
  ].filter((line): line is string => Boolean(line));

  if (includeSecrets && agentAuthToken) {
    lines.push("warning: keep the agent auth token carefully.");
  }

  return lines.join("\n");
}

function printCliPayload(payload: unknown, asJson: boolean, includeSecrets = false): void {
  if (asJson) {
    const prepared = isRecord(payload)
      ? prepareAdminCommandOutputPayload(payload, includeSecrets)
      : payload;
    process.stdout.write(`${JSON.stringify(prepared, null, 2)}\n`);
    return;
  }
  if (typeof payload === "string") {
    process.stdout.write(`${payload}\n`);
    return;
  }
  if (isRecord(payload)) {
    process.stdout.write(`${formatAdminCommandOutput(payload, { includeSecrets })}\n`);
    return;
  }
  process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
}

async function runAdminSetup(options: AdminSetupOptions): Promise<void> {
  if (options.plan) {
    const plan = createAdminSetupPlan(options);
    printCliPayload(options.json ? plan : formatAdminSetupPlanText(plan), options.json ?? false);
    return;
  }

  if (options.rpcUrl && !options.cluster) {
    throw new Error("--rpc-url requires --cluster");
  }

  const config = loadConfig();
  const daemonSocket = resolveDaemonSocket(options.daemonSocket);
  const showProgress = !options.json;

  // Resolve cluster
  const resolvedCluster = options.cluster
    ? resolveCliClusterProfile(options.cluster, config)
    : null;

  await confirmAdminSetupOverwrite({
    yes: options.yes,
    nonInteractive: options.nonInteractive,
    reuseExistingWallet: options.reuseExistingWallet,
  });

  const vaultPassword = await resolveAdminSetupVaultPassword(options);

  // Build Rust binary args for the full bootstrap
  const rustArgs: string[] = [
    "--json",
    "--non-interactive",
    "--vault-password-stdin",
    "--daemon-socket",
    daemonSocket,
    "setup",
  ];

  if (options.reuseExistingWallet) {
    rustArgs.push("--reuse-existing-wallet");
  }
  if (options.restoreWalletFrom) {
    rustArgs.push("--restore-wallet-from", options.restoreWalletFrom);
  }
  if (resolvedCluster) {
    rustArgs.push("--cluster", resolvedCluster.key);
  }
  if (options.rpcUrl) {
    rustArgs.push("--rpc-url", options.rpcUrl);
  }
  if (options.recipient) {
    rustArgs.push("--recipient", options.recipient);
  }
  if (options.allowNativeSol) {
    rustArgs.push("--allow-native-sol");
  }
  if (options.perTxMax) {
    rustArgs.push("--per-tx-max", options.perTxMax);
  }
  if (options.dailyMax) {
    rustArgs.push("--daily-max", options.dailyMax);
  }
  if (options.weeklyMax) {
    rustArgs.push("--weekly-max", options.weeklyMax);
  }
  for (const token of options.token ?? []) {
    rustArgs.push("--token", token);
  }
  for (const policyId of options.attachPolicyId ?? []) {
    rustArgs.push("--attach-policy-id", policyId);
  }
  if (options.attachBootstrapPolicies) {
    rustArgs.push("--attach-bootstrap-policies");
  }
  if (options.bootstrapOutput) {
    rustArgs.push("--bootstrap-output", options.bootstrapOutput);
  }
  if (options.deleteBootstrapOutput) {
    rustArgs.push("--delete-bootstrap-output");
  }

  const bootstrapProgress = createProgress("Setting up wallet access", showProgress);
  try {
    const result = await spawnRustBinary("solpay-admin", rustArgs, {
      env: {
        ...process.env,
        SOLPAY_VAULT_PASSWORD: undefined,
        SOLPAY_AGENT_AUTH_TOKEN: undefined,
      },
    });

    if (result.exitCode !== 0) {
      bootstrapProgress.fail();
      const output = result.stderr || result.stdout;
      if (output) {
        process.stderr.write(output.endsWith("\n") ? output : `${output}\n`);
      }
      process.exitCode = result.exitCode;
      return;
    }

    bootstrapProgress.succeed("Wallet setup completed");

    // Parse and display result
    let setupResult: Record<string, unknown> | null = null;
    try {
      setupResult = JSON.parse(result.stdout) as Record<string, unknown>;
    } catch {
      // Non-JSON output — display as-is
    }

    // Persist cluster and RPC settings
    const persistedConfig = loadConfig();
    if (resolvedCluster) {
      persistedConfig.cluster = resolvedCluster.key;
      persistedConfig.rpcUrl = options.rpcUrl ?? resolvedCluster.rpcUrl;
    }
    persistedConfig.rpcUrl = options.rpcUrl ?? persistedConfig.rpcUrl;
    saveConfig(persistedConfig);

    // Handle wallet backup
    if (options.backupOutput && setupResult) {
      const backupProgress = createProgress("Creating wallet backup", showProgress);
      try {
        const backupResult = await spawnRustBinary("solpay-admin", [
          "--json",
          "--non-interactive",
          "--vault-password-stdin",
          "backup",
          "--output",
          path.resolve(options.backupOutput),
          ...(options.backupOverwrite ? ["--overwrite"] : []),
        ]);
        if (backupResult.exitCode === 0) {
          backupProgress.succeed("Wallet backup created");
          if (setupResult) {
            setupResult.walletBackup = {
              status: "created",
              outputPath: path.resolve(options.backupOutput),
            };
          }
        } else {
          backupProgress.fail();
          if (setupResult) {
            setupResult.walletBackup = {
              status: "failed",
              error: backupResult.stderr.trim(),
            };
          }
        }
      } catch (error) {
        backupProgress.fail();
        if (setupResult) {
          setupResult.walletBackup = {
            status: "failed",
            error: renderError(error),
          };
        }
      }
    }

    const outputPayload = setupResult ?? result.stdout;
    printCliPayload(
      isRecord(outputPayload)
        ? { command: "setup", daemonSocket, ...outputPayload }
        : outputPayload,
      options.json ?? false,
      options.printAgentAuthToken ?? false,
    );

    if (!options.json) {
      process.stderr.write("\nNext steps:\n");
      process.stderr.write("1. Fund your wallet with SOL (for fees) and tokens\n");
      process.stderr.write("2. Configure spending policies: solpay admin tui\n");
      process.stderr.write("3. Start transferring: solpay transfer --help\n");
    }
  } catch (error) {
    bootstrapProgress.fail();
    throw error;
  }
}

async function runAdminTui(options: {
  daemonSocket?: string;
  bootstrapOutput?: string;
  deleteBootstrapOutput?: boolean;
  json?: boolean;
  printAgentAuthToken?: boolean;
}): Promise<void> {
  const daemonSocket = options.daemonSocket
    ? resolveDaemonSocket(options.daemonSocket)
    : undefined;

  const rustArgs: string[] = [];
  if (options.json) {
    rustArgs.push("--json");
  }
  if (daemonSocket) {
    rustArgs.push("--daemon-socket", daemonSocket);
  }
  rustArgs.push("tui");
  if (options.printAgentAuthToken) {
    rustArgs.push("--print-agent-auth-token");
  }

  const result = await spawnRustBinary("solpay-admin", rustArgs);

  if (result.exitCode !== 0) {
    const output = result.stderr || result.stdout;
    if (output) {
      process.stderr.write(output.endsWith("\n") ? output : `${output}\n`);
    }
    process.exitCode = result.exitCode;
    return;
  }

  // Parse and display TUI result
  let tuiResult: Record<string, unknown> | null = null;
  try {
    tuiResult = JSON.parse(result.stdout) as Record<string, unknown>;
  } catch {
    // Non-JSON output
  }

  if (tuiResult && tuiResult.canceled === true) {
    printCliPayload(
      options.json ? { command: "tui", canceled: true } : "tui canceled",
      options.json ?? false,
    );
    return;
  }

  const outputPayload = tuiResult ?? result.stdout;
  printCliPayload(
    isRecord(outputPayload) ? { command: "tui", ...outputPayload } : outputPayload,
    options.json ?? false,
    options.printAgentAuthToken ?? false,
  );
}

export function registerAdminCommands(program: Command): void {
  const admin = program.command("admin").description("Admin vault management commands");

  admin
    .command("setup")
    .description(
      "Set up vault, install daemon autostart, configure wallet access, and print wallet address",
    )
    .option("--plan", "Print a sanitized setup preview without prompting or mutating state", false)
    .option("--vault-password-stdin", "Read vault password from stdin", false)
    .option("--non-interactive", "Disable password prompts", false)
    .option("-y, --yes", "Skip the overwrite confirmation prompt", false)
    .option(
      "--reuse-existing-wallet",
      "Reuse the current local vault instead of generating a fresh wallet",
      false,
    )
    .option("--restore-wallet-from <path>", "Restore the wallet from an encrypted offline backup")
    .option(
      "--backup-output <path>",
      "Create an encrypted offline wallet backup at this path after setup",
    )
    .option("--backup-overwrite", "Allow replacing an existing wallet backup file", false)
    .option("--daemon-socket <path>", "Daemon unix socket path")
    .option("--per-tx-max <amount>", "Per-transaction max spend in base units")
    .option("--daily-max <amount>", "Daily max spend in base units")
    .option("--weekly-max <amount>", "Weekly max spend in base units")
    .option(
      "--token <mint>",
      "Allowed SPL token mint address",
      (value: string, acc: string[]) => {
        acc.push(value);
        return acc;
      },
      [] as string[],
    )
    .option("--allow-native-sol", "Allow native SOL transfers", false)
    .option("--cluster <name>", "Solana cluster for policy scope and active config")
    .option("--rpc-url <url>", "Persist RPC URL for the configured active cluster")
    .option("--recipient <address>", "Optional allowed recipient scope")
    .option(
      "--attach-policy-id <uuid>",
      "Attach the new agent key to an existing policy id",
      (value: string, acc: string[]) => {
        acc.push(value);
        return acc;
      },
      [] as string[],
    )
    .option(
      "--attach-bootstrap-policies",
      "Attach the refreshed agent key to the current enabled daemon policies",
      false,
    )
    .option("--bootstrap-output <path>", "Write temporary bootstrap JSON to this private path")
    .option("--delete-bootstrap-output", "Delete the bootstrap JSON after import", false)
    .option(
      "--print-agent-auth-token",
      "Print the freshly issued agent auth token",
      false,
    )
    .option("--json", "Print JSON output", false)
    .action(runAdminSetup);

  admin
    .command("tui")
    .description(
      "Launch the interactive terminal UI, then import the new agent token and activate the new wallet locally",
    )
    .option("--daemon-socket <path>", "Daemon unix socket path")
    .option("--bootstrap-output <path>", "Write temporary bootstrap JSON to this private path")
    .option("--delete-bootstrap-output", "Delete the bootstrap JSON after import", false)
    .option(
      "--print-agent-auth-token",
      "Print the freshly issued agent auth token",
      false,
    )
    .option("--json", "Print JSON output", false)
    .action(runAdminTui);

  admin
    .command("reset")
    .description("Reset the vault (discard all state)")
    .option("--json", "Print JSON output", false)
    .action(async (opts) => {
      const result = await spawnRustBinary("solpay-admin", [
        ...(opts.json ? ["--json"] : []),
        "reset",
      ]);
      if (opts.json) {
        process.stdout.write(result.stdout);
      } else {
        console.log("Resetting vault...");
        console.log(result.stdout);
      }
      if (result.exitCode !== 0) {
        process.stderr.write(result.stderr);
        process.exitCode = result.exitCode;
      }
    });

  const token = admin.command("token").description("Manage token spending policies");

  token
    .command("set")
    .description("Set spending limits for a token")
    .requiredOption("--token <key>", "Token key (usd1, usdc, sol)")
    .option("--per-tx <amount>", "Per-transaction maximum", parseFloat)
    .option("--daily <amount>", "Rolling 24h maximum", parseFloat)
    .option("--weekly <amount>", "Rolling 7d maximum", parseFloat)
    .action(async (opts) => {
      const config = loadConfig();
      const tokenConfig = config.tokens[opts.token];
      if (!tokenConfig && opts.token !== "sol") {
        console.error(`Unknown token: ${opts.token}`);
        process.exit(1);
      }

      if (!tokenConfig) {
        config.tokens[opts.token] = {
          mint: "native",
          decimals: 9,
          policy: {},
        };
      }

      const target = config.tokens[opts.token];
      if (!target.policy) target.policy = {};
      if (opts.perTx !== undefined) target.policy.perTx = opts.perTx;
      if (opts.daily !== undefined) target.policy.daily = opts.daily;
      if (opts.weekly !== undefined) target.policy.weekly = opts.weekly;

      saveConfig(config);
      console.log(`Updated policies for ${opts.token}:`);
      console.log(JSON.stringify(target.policy, null, 2));
    });

  token
    .command("show")
    .description("Show current token policies")
    .option("--json", "Print JSON output", false)
    .action((opts) => {
      const config = loadConfig();
      if (opts.json) {
        process.stdout.write(JSON.stringify(config.tokens, null, 2) + "\n");
      } else {
        for (const [key, tokenCfg] of Object.entries(config.tokens)) {
          console.log(`${key}: ${JSON.stringify(tokenCfg.policy ?? {})}`);
        }
      }
    });

  admin
    .command("list-approvals")
    .description("List pending manual approvals")
    .option("--json", "Print JSON output", false)
    .action(async (opts) => {
      const result = await spawnRustBinary("solpay-admin", [
        ...(opts.json ? ["--json"] : []),
        "list-approvals",
      ]);
      process.stdout.write(result.stdout);
      if (result.exitCode !== 0) {
        process.stderr.write(result.stderr);
        process.exitCode = result.exitCode;
      }
    });

  admin
    .command("approve")
    .description("Approve a pending request")
    .requiredOption("--id <uuid>", "Approval UUID")
    .option("--json", "Print JSON output", false)
    .action(async (opts) => {
      const result = await spawnRustBinary("solpay-admin", [
        ...(opts.json ? ["--json"] : []),
        "approve",
        "--id",
        opts.id,
      ]);
      process.stdout.write(result.stdout);
      if (result.exitCode !== 0) {
        process.stderr.write(result.stderr);
        process.exitCode = result.exitCode;
      }
    });

  admin
    .command("reject")
    .description("Reject a pending request")
    .requiredOption("--id <uuid>", "Approval UUID")
    .option("--json", "Print JSON output", false)
    .action(async (opts) => {
      const result = await spawnRustBinary("solpay-admin", [
        ...(opts.json ? ["--json"] : []),
        "reject",
        "--id",
        opts.id,
      ]);
      process.stdout.write(result.stdout);
      if (result.exitCode !== 0) {
        process.stderr.write(result.stderr);
        process.exitCode = result.exitCode;
      }
    });

  admin
    .command("backup")
    .description("Export encrypted backup")
    .requiredOption("--output <path>", "Output file path")
    .option("--overwrite", "Allow replacing an existing backup file", false)
    .option("--json", "Print JSON output", false)
    .action(async (opts) => {
      const result = await spawnRustBinary("solpay-admin", [
        ...(opts.json ? ["--json"] : []),
        "backup",
        "--output",
        path.resolve(opts.output),
        ...(opts.overwrite ? ["--overwrite"] : []),
      ]);
      process.stdout.write(result.stdout);
      if (result.exitCode !== 0) {
        process.stderr.write(result.stderr);
        process.exitCode = result.exitCode;
      }
    });

  admin
    .command("restore")
    .description("Restore from encrypted backup")
    .requiredOption("--from <path>", "Backup file path")
    .option("--json", "Print JSON output", false)
    .action(async (opts) => {
      const result = await spawnRustBinary("solpay-admin", [
        ...(opts.json ? ["--json"] : []),
        "restore",
        "--from",
        path.resolve(opts.from),
      ]);
      process.stdout.write(result.stdout);
      if (result.exitCode !== 0) {
        process.stderr.write(result.stderr);
        process.exitCode = result.exitCode;
      }
    });
}
