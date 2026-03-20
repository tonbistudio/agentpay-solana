/**
 * Security validation for admin passthrough commands.
 *
 * When the CLI passes arguments through to a Rust binary (solpay-admin,
 * solpay-agent, solpay-daemon), this module validates the daemon socket
 * path to prevent attacks via symlinked or world-writable sockets.
 *
 * Solana adaptation: uses ~/.solpay/ paths and solpay-* binary names
 * instead of the EVM ~/.agentpay/ and agentpay-* names.
 */

import { type SolpayConfig } from '../../packages/config/src/config.js';
import { assertTrustedDaemonSocketPath } from './fs-trust.js';
import type { RustBinaryName } from './admin-guard.js';
import * as os from 'node:os';
import * as path from 'node:path';

const HELP_FLAGS = new Set(['-h', '--help', '-V', '--version']);

function forwardedArgsPrefix(args: string[]): string[] {
  const terminatorIndex = args.indexOf('--');
  return terminatorIndex >= 0 ? args.slice(0, terminatorIndex) : args;
}

interface ResolvePassthroughDaemonSocketDeps {
  env?: NodeJS.ProcessEnv;
  assertTrustedDaemonSocketPath?: (targetPath: string, label?: string) => string;
}

interface ForwardedOptionValue {
  present: boolean;
  value: string | undefined;
}

type ResolvedDaemonSocketSource =
  | 'explicit'
  | 'env-daemon-socket'
  | 'config-daemon-socket'
  | 'default'
  | 'agent-default';

interface ResolvedDaemonSocketSelection {
  value: string;
  source: ResolvedDaemonSocketSource;
}

function findForwardedOptionOccurrences(args: string[], optionName: string): ForwardedOptionValue[] {
  const matches: ForwardedOptionValue[] = [];

  for (let index = 0; index < args.length; index += 1) {
    const current = args[index];
    if (current === '--') {
      break;
    }

    if (current === optionName) {
      const value = args[index + 1];
      if (value === undefined || value === '--' || value.startsWith('-')) {
        throw new Error(
          `${optionName} requires a path; use ${optionName}=<path> if the path starts with -`,
        );
      }
      matches.push({
        present: true,
        value,
      });
      index += 1;
      continue;
    }

    if (current.startsWith(`${optionName}=`)) {
      matches.push({
        present: true,
        value: current.slice(optionName.length + 1),
      });
    }
  }

  return matches;
}

function presentString(value: string | undefined): string | null {
  const normalized = value?.trim();
  return normalized ? normalized : null;
}

/** Default daemon socket path for Solana AgentPay. */
function defaultDaemonSocketPath(): string {
  return path.join(os.homedir(), '.solpay', 'daemon.sock');
}

function resolvePassthroughDaemonSocketSelection(
  binaryName: RustBinaryName,
  forwardedValue: ForwardedOptionValue,
  env: NodeJS.ProcessEnv,
  config: SolpayConfig,
): ResolvedDaemonSocketSelection {
  const forwardedSocket = presentString(forwardedValue.value);
  if (forwardedSocket) {
    return { value: forwardedSocket, source: 'explicit' };
  }

  const envSocket = presentString(env.SOLPAY_DAEMON_SOCKET);
  if (envSocket) {
    return { value: envSocket, source: 'env-daemon-socket' };
  }

  const configAny = config as Record<string, unknown>;
  const configuredSocket = presentString(configAny.daemonSocket as string | undefined);
  if (configuredSocket) {
    return { value: configuredSocket, source: 'config-daemon-socket' };
  }

  return {
    value: defaultDaemonSocketPath(),
    source: 'agent-default',
  };
}

export function forwardedArgsSkipDaemonSocketValidation(args: string[]): boolean {
  const forwarded = forwardedArgsPrefix(args);
  return forwarded[0] === 'help' || forwarded.some((arg) => HELP_FLAGS.has(arg));
}

export function readForwardedLongOptionValue(
  args: string[],
  optionName: string,
): ForwardedOptionValue {
  const matches = findForwardedOptionOccurrences(args, optionName);
  if (matches.length > 1) {
    throw new Error(`${optionName} may only be provided once`);
  }

  if (matches.length === 1) {
    return matches[0];
  }

  return {
    present: false,
    value: undefined,
  };
}

const DAEMON_BINARY_NAMES = new Set<string>([
  'solpay-daemon',
  'vault-cli-daemon',
]);

export function resolveValidatedPassthroughDaemonSocket(
  binaryName: RustBinaryName,
  args: string[],
  config: SolpayConfig,
  deps: ResolvePassthroughDaemonSocketDeps = {},
): string | null {
  if (DAEMON_BINARY_NAMES.has(binaryName) || forwardedArgsSkipDaemonSocketValidation(args)) {
    return null;
  }

  const env = deps.env ?? process.env;
  const trustDaemonSocketPath = deps.assertTrustedDaemonSocketPath ?? assertTrustedDaemonSocketPath;
  const forwardedValue = readForwardedLongOptionValue(args, '--daemon-socket');

  if (forwardedValue.present && !presentString(forwardedValue.value)) {
    throw new Error('--daemon-socket requires a path');
  }

  const selection = resolvePassthroughDaemonSocketSelection(binaryName, forwardedValue, env, config);

  return trustDaemonSocketPath(selection.value);
}
