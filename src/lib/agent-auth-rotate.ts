/**
 * Rotate agent auth tokens for Solana AgentPay.
 *
 * The daemon issues a new auth token for an existing agent key (Ed25519 pubkey)
 * and invalidates the old one. The new token is stored in the macOS Keychain
 * and the config file is updated to reference the correct agentKeyId.
 *
 * This is a non-destructive operation — the Ed25519 agent keypair itself is
 * unchanged; only the bearer token used for daemon auth is replaced.
 */

import {
  loadConfig,
  saveConfig,
  type SolpayConfig,
} from '../../packages/config/src/config.js';
import {
  AGENT_AUTH_TOKEN_KEYCHAIN_SERVICE,
  assertValidAgentKeyId,
  storeAgentAuthTokenInKeychain,
} from './keychain.js';

export interface RotateAgentAuthTokenAdminArgsInput {
  agentKeyId: string;
  vaultPassword?: string;
  vaultPasswordStdin?: boolean;
  nonInteractive?: boolean;
  daemonSocket?: string;
}

export interface RotateAgentAuthTokenAdminOutput {
  agent_key_id: string;
  agent_auth_token: string;
  agent_auth_token_redacted: boolean;
}

export interface CompleteAgentAuthRotationResult {
  agentKeyId: string;
  keychain: {
    stored: true;
    service: string;
  };
  config: Record<string, unknown>;
}

interface CompleteAgentAuthRotationDeps {
  storeAgentAuthToken?: (agentKeyId: string, token: string) => void;
  readConfig?: () => SolpayConfig;
  saveConfig?: (config: SolpayConfig) => void;
}

function redactConfigSecrets(config: SolpayConfig): Record<string, unknown> {
  const redacted: Record<string, unknown> = { ...config };
  if ('agentAuthToken' in redacted) {
    redacted.agentAuthToken = '***REDACTED***';
  }
  return redacted;
}

export function buildRotateAgentAuthTokenAdminArgs(
  input: RotateAgentAuthTokenAdminArgsInput,
): string[] {
  const args = ['--json', '--quiet'];

  if (input.vaultPassword) {
    throw new Error(
      'insecure vaultPassword is disabled; use vaultPasswordStdin or an interactive prompt',
    );
  }
  if (input.vaultPasswordStdin) {
    args.push('--vault-password-stdin');
  }
  if (input.nonInteractive) {
    args.push('--non-interactive');
  }
  if (input.daemonSocket) {
    args.push('--daemon-socket', input.daemonSocket);
  }

  args.push(
    'rotate-agent-auth-token',
    '--agent-key-id',
    assertValidAgentKeyId(input.agentKeyId),
    '--print-agent-auth-token',
  );

  return args;
}

export function completeAgentAuthRotation(
  output: RotateAgentAuthTokenAdminOutput,
  deps: CompleteAgentAuthRotationDeps = {},
): CompleteAgentAuthRotationResult {
  const agentKeyId = assertValidAgentKeyId(output.agent_key_id);
  if (output.agent_auth_token_redacted) {
    throw new Error('rotate-agent-auth-token returned a redacted agent auth token');
  }
  if (!output.agent_auth_token?.trim()) {
    throw new Error('rotate-agent-auth-token returned an empty agent auth token');
  }

  const storeAgentAuthToken = deps.storeAgentAuthToken ?? storeAgentAuthTokenInKeychain;
  const load = deps.readConfig ?? loadConfig;
  const persist = deps.saveConfig ?? saveConfig;

  load();
  storeAgentAuthToken(agentKeyId, output.agent_auth_token);

  const updated = load();
  const configAny = updated as Record<string, unknown>;
  configAny.agentKeyId = agentKeyId;
  if ('agentAuthToken' in configAny) {
    delete configAny.agentAuthToken;
  }
  persist(updated);

  return {
    agentKeyId,
    keychain: {
      stored: true,
      service: AGENT_AUTH_TOKEN_KEYCHAIN_SERVICE,
    },
    config: redactConfigSecrets(updated),
  };
}
