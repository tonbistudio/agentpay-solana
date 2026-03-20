/**
 * Revoke agent keys via daemon for Solana AgentPay.
 *
 * When an agent key (Ed25519 keypair) is compromised or no longer needed,
 * this module:
 * 1. Builds the CLI args for the solpay-admin revoke-agent-key command
 * 2. After the daemon confirms revocation, cleans up the keychain + config
 *
 * The daemon maintains an internal revocation list — once revoked, the
 * agent key's auth token is permanently rejected.
 */

import {
  loadConfig,
  saveConfig,
  type SolpayConfig,
} from '../../packages/config/src/config.js';
import {
  AGENT_AUTH_TOKEN_KEYCHAIN_SERVICE,
  assertValidAgentKeyId,
  deleteAgentAuthTokenFromKeychain,
} from './keychain.js';

export interface RevokeAgentKeyAdminArgsInput {
  agentKeyId: string;
  vaultPassword?: string;
  vaultPasswordStdin?: boolean;
  nonInteractive?: boolean;
  daemonSocket?: string;
}

export interface RevokeAgentKeyAdminOutput {
  agent_key_id: string;
  revoked: boolean;
}

export interface CompleteAgentKeyRevocationResult {
  agentKeyId: string;
  revoked: true;
  keychain: {
    removed: boolean;
    service: string | null;
  };
  config: Record<string, unknown>;
}

interface CompleteAgentKeyRevocationDeps {
  platform?: NodeJS.Platform;
  deleteAgentAuthToken?: (agentKeyId: string) => boolean;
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

export function buildRevokeAgentKeyAdminArgs(input: RevokeAgentKeyAdminArgsInput): string[] {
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

  args.push('revoke-agent-key', '--agent-key-id', assertValidAgentKeyId(input.agentKeyId));

  return args;
}

export function completeAgentKeyRevocation(
  output: RevokeAgentKeyAdminOutput,
  deps: CompleteAgentKeyRevocationDeps = {},
): CompleteAgentKeyRevocationResult {
  const platform = deps.platform ?? process.platform;
  const agentKeyId = assertValidAgentKeyId(output.agent_key_id);
  if (!output.revoked) {
    throw new Error('revoke-agent-key did not confirm revocation');
  }

  const removeAgentAuthToken = deps.deleteAgentAuthToken ?? deleteAgentAuthTokenFromKeychain;
  const load = deps.readConfig ?? loadConfig;
  const persist = deps.saveConfig ?? saveConfig;

  const existing = load();
  const removed = removeAgentAuthToken(agentKeyId);

  const updated = { ...existing };
  const configAny = updated as Record<string, unknown>;
  if (configAny.agentKeyId === agentKeyId) {
    delete configAny.agentKeyId;
    if ('agentAuthToken' in configAny) {
      delete configAny.agentAuthToken;
    }
  }
  persist(updated);

  return {
    agentKeyId,
    revoked: true,
    keychain: {
      removed,
      service: platform === 'darwin' ? AGENT_AUTH_TOKEN_KEYCHAIN_SERVICE : null,
    },
    config: redactConfigSecrets(updated),
  };
}
