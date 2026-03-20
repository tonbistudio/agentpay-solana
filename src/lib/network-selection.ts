/**
 * Network/cluster selection — resolves a cluster name or custom RPC URL
 * to a validated Solana cluster profile.
 *
 * Solana uses "clusters" (mainnet, devnet, testnet) instead of EVM chain IDs.
 * Custom RPC URLs are supported for private validators or RPC providers.
 */

import type { SolpayConfig } from "../../packages/config/src/config.js";
import { BUILTIN_CLUSTERS, type ClusterProfile } from "../../packages/config/src/builtins.js";

function presentString(value: string | undefined | null): string | undefined {
  const normalized = value?.trim();
  return normalized ? normalized : undefined;
}

function resolveActiveClusterSelector(config: SolpayConfig): string | undefined {
  const activeCluster = presentString(config.cluster);
  if (activeCluster) {
    return activeCluster;
  }
  return undefined;
}

/**
 * Resolve a cluster profile from a selector string (e.g., "mainnet", "devnet")
 * against builtins and config.
 */
export function resolveClusterProfile(
  selector: string,
): ClusterProfile | undefined {
  return BUILTIN_CLUSTERS.find(
    (c) => c.key === selector || c.name.toLowerCase() === selector.toLowerCase(),
  );
}

export function resolveCliClusterProfile(
  selector: string | undefined,
  config: SolpayConfig,
  label = "cluster",
): ClusterProfile {
  const explicitSelector = presentString(selector);
  const resolvedSelector = explicitSelector ?? resolveActiveClusterSelector(config);
  if (!resolvedSelector) {
    throw new Error(`${label} is required`);
  }

  const profile = resolveClusterProfile(resolvedSelector);
  if (!profile) {
    throw new Error(
      `${label} '${resolvedSelector}' is not a configured or builtin cluster name`,
    );
  }

  return profile;
}

/**
 * Validate that an RPC URL looks safe (https or localhost http).
 */
function assertSafeRpcUrl(url: string, label: string): string {
  const trimmed = url.trim();
  if (!trimmed) {
    throw new Error(`${label} must not be empty`);
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`${label} is not a valid URL`);
  }

  if (parsed.protocol === "https:") {
    return trimmed;
  }

  if (
    parsed.protocol === "http:" &&
    (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
  ) {
    return trimmed;
  }

  throw new Error(
    `${label} must use https, or http with localhost/127.0.0.1`,
  );
}

export function resolveCliRpcUrl(
  rpcUrl: string | undefined,
  selector: string | undefined,
  config: SolpayConfig,
): string {
  const explicitRpcUrl = presentString(rpcUrl);
  if (explicitRpcUrl) {
    return assertSafeRpcUrl(explicitRpcUrl, "rpcUrl");
  }

  const profile = resolveCliClusterProfile(selector, config);
  const profileRpcUrl = presentString(profile.rpcUrl);
  if (profileRpcUrl) {
    return assertSafeRpcUrl(profileRpcUrl, "rpcUrl");
  }

  const configuredRpcUrl = presentString(config.rpcUrl);
  if (configuredRpcUrl) {
    return assertSafeRpcUrl(configuredRpcUrl, "rpcUrl");
  }

  throw new Error("rpcUrl is required");
}
