/**
 * Clear stored agent auth tokens for Solana AgentPay.
 *
 * Removes agent auth tokens from the macOS Keychain and cleans up
 * any corresponding entries in the config file. Used when an agent
 * key is no longer needed or before re-registering a new agent.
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

export interface ClearAgentAuthTokenResult {
  agentKeyId: string;
  keychain: {
    removed: boolean;
    service: string | null;
  };
  config: Record<string, unknown>;
}

interface ClearAgentAuthTokenDeps {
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

export function clearAgentAuthToken(
  agentKeyId: string,
  deps: ClearAgentAuthTokenDeps = {},
): ClearAgentAuthTokenResult {
  const platform = deps.platform ?? process.platform;
  const normalizedAgentKeyId = assertValidAgentKeyId(agentKeyId);
  const removeAgentAuthToken = deps.deleteAgentAuthToken ?? deleteAgentAuthTokenFromKeychain;
  const load = deps.readConfig ?? loadConfig;
  const persist = deps.saveConfig ?? saveConfig;

  const existing = load();
  const removed = removeAgentAuthToken(normalizedAgentKeyId);

  // Clean up config entries that reference this agent key
  const updated = { ...existing };
  const configAny = updated as Record<string, unknown>;
  if (configAny.agentKeyId === normalizedAgentKeyId) {
    delete configAny.agentKeyId;
  }
  if ('agentAuthToken' in configAny) {
    delete configAny.agentAuthToken;
  }
  persist(updated);

  return {
    agentKeyId: normalizedAgentKeyId,
    keychain: {
      removed,
      service: platform === 'darwin' ? AGENT_AUTH_TOKEN_KEYCHAIN_SERVICE : null,
    },
    config: redactConfigSecrets(updated),
  };
}
