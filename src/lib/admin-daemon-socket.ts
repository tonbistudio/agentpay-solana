/**
 * Unix socket path resolution & validation for Solana AgentPay daemon.
 *
 * Find daemon socket, check if daemon is running, validate socket permissions.
 *
 * Adapts the EVM admin daemon socket to Solana:
 * - Default socket at ~/.solpay/daemon.sock (user-owned, not root-owned)
 * - SOLPAY_DAEMON_SOCKET env var instead of AGENTPAY_DAEMON_SOCKET
 * - No root-owned managed socket paths — simpler model for Solana
 * - Config key: daemonSocket (optional override in config.json)
 */
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { loadConfig, type SolpayConfig } from "../../packages/config/src/config.js";

const SOLPAY_HOME = path.join(os.homedir(), ".solpay");
export const DEFAULT_DAEMON_SOCKET_PATH = path.join(SOLPAY_HOME, "daemon.sock");

export type AdminDaemonSocketSource =
  | "explicit"
  | "env-daemon-socket"
  | "config-daemon-socket"
  | "default";

export interface ResolvedAdminDaemonSocketSelection {
  value: string;
  source: AdminDaemonSocketSource;
}

interface ResolveValidatedAdminDaemonSocketDeps {
  env?: NodeJS.ProcessEnv;
}

function presentString(value: string | undefined): string | null {
  const normalized = value?.trim();
  return normalized ? normalized : null;
}

function renderError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function resolveAdminDaemonSocketSelection(
  explicitValue: string | undefined,
  config: SolpayConfig,
  env: NodeJS.ProcessEnv = process.env,
): ResolvedAdminDaemonSocketSelection {
  if (explicitValue !== undefined) {
    const explicitSocket = presentString(explicitValue);
    if (!explicitSocket) throw new Error("--daemon-socket requires a path");
    return { value: explicitSocket, source: "explicit" };
  }

  const envSocket = presentString(env.SOLPAY_DAEMON_SOCKET);
  if (envSocket) {
    return { value: envSocket, source: "env-daemon-socket" };
  }

  // Check if config has a daemonSocket field
  const configRecord = config as Record<string, unknown>;
  const configSocket = presentString(configRecord.daemonSocket as string | undefined);
  if (configSocket) {
    return { value: configSocket, source: "config-daemon-socket" };
  }

  return { value: DEFAULT_DAEMON_SOCKET_PATH, source: "default" };
}

export function wrapAdminDaemonSocketError(
  message: string,
  source: AdminDaemonSocketSource,
  env: NodeJS.ProcessEnv = process.env,
): Error {
  const lines = [message];

  if (source === "explicit") {
    lines.push(
      `Recovery: rerun without \`--daemon-socket\`, or point it at the default socket \`${DEFAULT_DAEMON_SOCKET_PATH}\`.`,
    );
  } else if (source === "env-daemon-socket") {
    lines.push(
      `Recovery: unset \`SOLPAY_DAEMON_SOCKET\` or point it at the default socket \`${DEFAULT_DAEMON_SOCKET_PATH}\`.`,
    );
  } else if (source === "config-daemon-socket") {
    lines.push(
      `Recovery: remove the daemonSocket field from ~/.solpay/config.json to fall back to \`${DEFAULT_DAEMON_SOCKET_PATH}\`.`,
    );
  }

  lines.push("Then verify with 'solpay status --strict'.");
  lines.push(
    "If the daemon/socket is missing, run 'solpay admin setup' to create a new wallet and start the daemon.",
  );
  return new Error(lines.join("\n"));
}

/**
 * Validate that the daemon socket path exists and appears to be a socket file.
 */
export function validateDaemonSocketPath(socketPath: string): string {
  const resolvedPath = path.resolve(socketPath);

  // Check parent directory exists
  const parentDir = path.dirname(resolvedPath);
  if (!fs.existsSync(parentDir)) {
    throw new Error(`daemon socket parent directory does not exist: ${parentDir}`);
  }

  // On Unix, check if the socket file exists
  if (process.platform !== "win32") {
    try {
      const stats = fs.statSync(resolvedPath);
      if (!stats.isSocket()) {
        throw new Error(`path exists but is not a socket: ${resolvedPath}`);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        throw new Error(`daemon socket does not exist: ${resolvedPath}`);
      }
      throw error;
    }
  }

  return resolvedPath;
}

export function resolveValidatedAdminDaemonSocket(
  explicitValue: string | undefined,
  config: SolpayConfig,
  deps: ResolveValidatedAdminDaemonSocketDeps = {},
): string {
  const env = deps.env ?? process.env;
  const selection = resolveAdminDaemonSocketSelection(explicitValue, config, env);

  try {
    return validateDaemonSocketPath(selection.value);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw wrapAdminDaemonSocketError(message, selection.source, env);
  }
}

/**
 * Check if the daemon is running by attempting a socket connection.
 * Returns true if the daemon responds, false otherwise.
 */
export function isDaemonRunning(socketPath?: string): Promise<boolean> {
  const resolvedSocket = socketPath ?? DEFAULT_DAEMON_SOCKET_PATH;

  return new Promise((resolve) => {
    if (!fs.existsSync(resolvedSocket)) {
      resolve(false);
      return;
    }

    const client = net.createConnection({ path: resolvedSocket }, () => {
      client.destroy();
      resolve(true);
    });

    client.on("error", () => {
      client.destroy();
      resolve(false);
    });

    // Timeout after 2 seconds
    client.setTimeout(2000, () => {
      client.destroy();
      resolve(false);
    });
  });
}
