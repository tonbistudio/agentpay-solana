/**
 * Passthrough commands to daemon via Unix socket for Solana AgentPay.
 *
 * Generic request/response passthrough for admin operations. Sends
 * length-prefixed JSON messages over the Unix domain socket to the
 * Rust daemon, matching the vault-transport-unix protocol.
 *
 * Protocol: Each message is a 4-byte big-endian length prefix followed
 * by the JSON payload bytes. The daemon responds with the same framing.
 *
 * Adapts the EVM admin passthrough to Solana:
 * - Same length-prefixed JSON protocol as vault-transport-unix
 * - Default socket at ~/.solpay/daemon.sock
 * - SOLPAY_ prefixed env vars instead of AGENTPAY_
 */
import net from "node:net";
import { loadConfig, type SolpayConfig } from "../../packages/config/src/config.js";
import {
  resolveAdminDaemonSocketSelection,
  type AdminDaemonSocketSource,
  wrapAdminDaemonSocketError,
  DEFAULT_DAEMON_SOCKET_PATH,
} from "./admin-daemon-socket.js";

const MAX_RESPONSE_BYTES = 256 * 1024;
const DEFAULT_TIMEOUT_MS = 30_000;

export interface DaemonPassthroughRequest {
  command: string;
  payload?: Record<string, unknown>;
}

export interface DaemonPassthroughResponse {
  success: boolean;
  data?: Record<string, unknown>;
  error?: string;
}

export interface AdminPassthroughOptions {
  daemonSocket?: string;
  timeoutMs?: number;
  config?: SolpayConfig;
}

function renderError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Encode a JSON message with a 4-byte big-endian length prefix.
 * This matches the vault-transport-unix protocol used by the Rust daemon.
 */
function encodeLengthPrefixedMessage(message: unknown): Buffer {
  const jsonBytes = Buffer.from(JSON.stringify(message), "utf8");
  const header = Buffer.alloc(4);
  header.writeUInt32BE(jsonBytes.length, 0);
  return Buffer.concat([header, jsonBytes]);
}

/**
 * Read a length-prefixed JSON response from a socket buffer.
 * Returns the parsed response and the number of bytes consumed.
 */
function decodeLengthPrefixedResponse(
  buffer: Buffer,
): { response: unknown; consumed: number } | null {
  if (buffer.length < 4) return null;

  const length = buffer.readUInt32BE(0);
  if (length > MAX_RESPONSE_BYTES) {
    throw new Error(
      `daemon response exceeds maximum size (${length} > ${MAX_RESPONSE_BYTES})`,
    );
  }

  if (buffer.length < 4 + length) return null;

  const jsonBytes = buffer.subarray(4, 4 + length);
  const response = JSON.parse(jsonBytes.toString("utf8"));
  return { response, consumed: 4 + length };
}

/**
 * Send a request to the daemon via Unix socket and return the response.
 * Uses length-prefixed JSON framing matching vault-transport-unix.
 */
export async function sendDaemonRequest(
  request: DaemonPassthroughRequest,
  options: AdminPassthroughOptions = {},
): Promise<DaemonPassthroughResponse> {
  const config = options.config ?? loadConfig();
  const env = process.env;
  const selection = resolveAdminDaemonSocketSelection(
    options.daemonSocket,
    config,
    env,
  );
  const socketPath = selection.value;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return new Promise((resolve, reject) => {
    const client = net.createConnection({ path: socketPath }, () => {
      const message = encodeLengthPrefixedMessage(request);
      client.write(message);
    });

    let buffer = Buffer.alloc(0);
    let resolved = false;

    client.on("data", (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);

      try {
        const decoded = decodeLengthPrefixedResponse(buffer);
        if (decoded) {
          resolved = true;
          client.destroy();
          const response = decoded.response as DaemonPassthroughResponse;
          resolve(response);
        }
      } catch (error) {
        resolved = true;
        client.destroy();
        reject(new Error(`failed to parse daemon response: ${renderError(error)}`));
      }
    });

    client.on("error", (error) => {
      if (!resolved) {
        resolved = true;
        const message = `daemon socket connection failed: ${renderError(error)}`;
        reject(wrapAdminDaemonSocketError(message, selection.source, env));
      }
    });

    client.on("close", () => {
      if (!resolved) {
        resolved = true;
        reject(new Error("daemon socket closed before a complete response was received"));
      }
    });

    client.setTimeout(timeoutMs, () => {
      if (!resolved) {
        resolved = true;
        client.destroy();
        reject(new Error(`daemon request timed out after ${timeoutMs}ms`));
      }
    });
  });
}

/**
 * Send a generic admin passthrough command and return the parsed result.
 * This is the main entry point for CLI commands that proxy to the daemon.
 */
export async function adminPassthrough(
  command: string,
  payload?: Record<string, unknown>,
  options?: AdminPassthroughOptions,
): Promise<DaemonPassthroughResponse> {
  return sendDaemonRequest(
    { command, payload },
    options,
  );
}

/**
 * Check which raw admin commands should be blocked from direct passthrough.
 * Returns a user-facing error message if the command is blocked, or null if allowed.
 */
export function blockedRawAdminPassthroughMessage(
  command: string | undefined,
): string | null {
  if (command === "rotate-agent-auth-token") {
    return "'solpay admin rotate-agent-auth-token' is disabled; use 'solpay config agent-auth rotate' so the rotated token is stored securely.";
  }
  if (command === "revoke-agent-key") {
    return "'solpay admin revoke-agent-key' is disabled; use 'solpay config agent-auth revoke' so local credentials are removed safely.";
  }
  return null;
}

/**
 * Format the help text for admin passthrough, rewriting binary names
 * to match the solpay CLI conventions.
 */
export function rewriteAdminHelpText(value: string): string {
  return value
    .replaceAll("vault-cli-admin", "solpay admin")
    .replace(/^\s*bootstrap\s+.*\n/gmu, "")
    .replace(/^\s*rotate-agent-auth-token\s+.*\n/gmu, "")
    .replace(/^\s*revoke-agent-key\s+.*\n/gmu, "");
}
