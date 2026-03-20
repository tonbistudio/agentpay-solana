/**
 * Migrate legacy agent tokens to the new keychain-backed format.
 *
 * Earlier versions of Solana AgentPay stored the agent auth token directly
 * in config.json (~/.solpay/config.json). This module migrates that token
 * to the macOS Keychain for improved security, then removes it from config.
 *
 * Migration flow:
 * 1. Read agentAuthToken from config.json
 * 2. Store it in macOS Keychain under the agent key ID
 * 3. Remove agentAuthToken from config.json
 * 4. Ensure agentKeyId is persisted in config.json
 */

import {
  loadConfig,
  saveConfig,
  type SolpayConfig,
} from '../../packages/config/src/config.js';
import {
  AGENT_AUTH_TOKEN_KEYCHAIN_SERVICE,
  assertValidAgentKeyId,
  readAgentAuthTokenFromKeychain,
  storeAgentAuthTokenInKeychain,
} from './keychain.js';

export interface MigrateLegacyAgentAuthInput {
  agentKeyId?: string;
  overwriteKeychain?: boolean;
}

export interface MigrateLegacyAgentAuthResult {
  agentKeyId: string;
  source: 'config';
  keychain: {
    service: string;
    stored: boolean;
    overwritten: boolean;
    alreadyPresent: boolean;
    matchedExisting: boolean;
  };
  config: Record<string, unknown>;
}

interface MigrateLegacyAgentAuthDeps {
  platform?: NodeJS.Platform;
  readConfig?: () => SolpayConfig;
  saveConfig?: (config: SolpayConfig) => void;
  readAgentAuthToken?: (agentKeyId: string) => string | null;
  storeAgentAuthToken?: (agentKeyId: string, token: string) => void;
}

function presentSecret(value: string | undefined): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  return value.trim().length > 0 ? value : null;
}

function redactConfigSecrets(config: SolpayConfig): Record<string, unknown> {
  const redacted: Record<string, unknown> = { ...config };
  if ('agentAuthToken' in redacted) {
    redacted.agentAuthToken = '***REDACTED***';
  }
  return redacted;
}

function resolveConfiguredAgentKeyId(
  config: Record<string, unknown>,
  explicitAgentKeyId: string | undefined,
): string | undefined {
  const configuredAgentKeyId =
    typeof config.agentKeyId === 'string' ? config.agentKeyId.trim() : undefined;
  if (!configuredAgentKeyId) {
    return undefined;
  }

  try {
    return assertValidAgentKeyId(configuredAgentKeyId);
  } catch (error) {
    if (explicitAgentKeyId) {
      return undefined;
    }
    const renderedError =
      error instanceof Error ? error.message : String(error);
    throw new Error(
      renderedError +
        '; pass --agent-key-id to migrate the legacy config secret explicitly',
    );
  }
}

export function migrateLegacyAgentAuthToken(
  input: MigrateLegacyAgentAuthInput = {},
  deps: MigrateLegacyAgentAuthDeps = {},
): MigrateLegacyAgentAuthResult {
  const platform = deps.platform ?? process.platform;
  if (platform !== 'darwin') {
    throw new Error('legacy agent auth migration requires macOS Keychain');
  }

  const load = deps.readConfig ?? loadConfig;
  const persist = deps.saveConfig ?? saveConfig;
  const readAgentAuthToken = deps.readAgentAuthToken ?? readAgentAuthTokenFromKeychain;
  const storeAgentAuthToken = deps.storeAgentAuthToken ?? storeAgentAuthTokenInKeychain;

  const explicitAgentKeyId = input.agentKeyId ? assertValidAgentKeyId(input.agentKeyId) : undefined;
  const config = load();
  const configAny = config as Record<string, unknown>;
  const configuredAgentKeyId = resolveConfiguredAgentKeyId(configAny, explicitAgentKeyId);

  if (explicitAgentKeyId && configuredAgentKeyId && explicitAgentKeyId !== configuredAgentKeyId) {
    throw new Error(
      'explicit --agent-key-id does not match the configured agentKeyId; refuse to bind a legacy config secret to a different agent',
    );
  }

  const agentKeyId = explicitAgentKeyId ?? configuredAgentKeyId;
  if (!agentKeyId) {
    throw new Error('agentKeyId is required; pass --agent-key-id or configure agentKeyId first');
  }

  const legacyToken = presentSecret(configAny.agentAuthToken as string | undefined);
  if (!legacyToken) {
    throw new Error('config.json does not contain a legacy agentAuthToken to migrate');
  }

  const existingKeychainToken = readAgentAuthToken(agentKeyId);
  const alreadyPresent = existingKeychainToken !== null;
  let matchedExisting = false;
  let stored = false;
  let overwritten = false;

  if (existingKeychainToken === null) {
    storeAgentAuthToken(agentKeyId, legacyToken);
    stored = true;
  } else if (existingKeychainToken === legacyToken) {
    matchedExisting = true;
  } else {
    if (!input.overwriteKeychain) {
      throw new Error(
        'macOS Keychain already contains a different agent auth token for this agentKeyId; rerun with --overwrite-keychain after verifying the correct credential',
      );
    }

    storeAgentAuthToken(agentKeyId, legacyToken);
    stored = true;
    overwritten = true;
  }

  const updatedConfig = { ...config };
  const updatedAny = updatedConfig as Record<string, unknown>;
  if (configuredAgentKeyId !== agentKeyId) {
    updatedAny.agentKeyId = agentKeyId;
  }
  if ('agentAuthToken' in updatedAny) {
    delete updatedAny.agentAuthToken;
  }
  persist(updatedConfig);

  return {
    agentKeyId,
    source: 'config',
    keychain: {
      service: AGENT_AUTH_TOKEN_KEYCHAIN_SERVICE,
      stored,
      overwritten,
      alreadyPresent,
      matchedExisting,
    },
    config: redactConfigSecrets(updatedConfig),
  };
}
