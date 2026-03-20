/**
 * Wallet profile display for Solana AgentPay.
 *
 * Shows wallet address (Base58), cluster, configured SPL tokens,
 * policies, and balance summary.
 *
 * Adapts the EVM wallet profile to Solana:
 * - Base58 public keys instead of 0x addresses
 * - Clusters (mainnet, devnet) instead of chain IDs
 * - SPL tokens instead of ERC-20 tokens
 * - Lamports instead of wei
 */
import { loadConfig, type SolpayConfig } from "../../packages/config/src/config.js";
import { BUILTIN_TOKENS, BUILTIN_CLUSTERS } from "../../packages/config/src/builtins.js";
import { SolanaRpc } from "../../packages/rpc/src/rpc.js";
import { readWalletState, type WalletState } from "./wallet-state.js";

function presentString(value: string | undefined | null): string | undefined {
  const normalized = value?.trim();
  return normalized ? normalized : undefined;
}

function renderError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface WalletProfile {
  pubkey: string;
  cluster: string;
  clusterName: string;
  rpcUrl: string;
  vaultKeyId?: string;
  vaultPublicKey?: string;
  agentKeyId?: string;
  policyAttachment?: string;
  attachedPolicyIds?: string[];
  networkScope?: string;
  assetScope?: string;
  recipientScope?: string;
  policyNote?: string;
}

export interface WalletBalanceEntry {
  tokenKey: string;
  symbol: string;
  name?: string;
  cluster: string;
  kind: "native" | "spl";
  mint: string;
  decimals: number;
  balance?: {
    raw: string;
    formatted: string;
  };
  error?: string;
}

export interface WalletProfileWithBalances extends WalletProfile {
  balances: WalletBalanceEntry[];
}

export function resolveWalletProfile(config?: SolpayConfig): WalletProfile {
  const cfg = config ?? loadConfig();
  const walletState = readWalletState();

  if (!walletState) {
    throw new Error(
      "wallet state is unavailable; run 'solpay admin setup' to create a wallet",
    );
  }

  const clusterProfile = BUILTIN_CLUSTERS.find((c) => c.key === cfg.cluster);

  return {
    pubkey: walletState.pubkey,
    cluster: walletState.cluster,
    clusterName: clusterProfile?.name ?? walletState.cluster,
    rpcUrl: cfg.rpcUrl,
  };
}

export function resolveWalletAddress(config?: SolpayConfig): string {
  const profile = resolveWalletProfile(config);
  return profile.pubkey;
}

function collectBalanceTargets(
  config: SolpayConfig,
): Array<{
  tokenKey: string;
  symbol: string;
  name: string;
  mint: string;
  decimals: number;
  isNative: boolean;
}> {
  const targets: Array<{
    tokenKey: string;
    symbol: string;
    name: string;
    mint: string;
    decimals: number;
    isNative: boolean;
  }> = [];

  // Always include native SOL
  targets.push({
    tokenKey: "sol",
    symbol: "SOL",
    name: "SOL",
    mint: "native",
    decimals: 9,
    isNative: true,
  });

  // Add configured tokens
  for (const [key, tokenConfig] of Object.entries(config.tokens)) {
    if (tokenConfig.mint === "native") continue;
    const builtin = BUILTIN_TOKENS.find((t) => t.key === key);
    targets.push({
      tokenKey: key,
      symbol: builtin?.name ?? key.toUpperCase(),
      name: builtin?.name ?? key.toUpperCase(),
      mint: tokenConfig.mint,
      decimals: tokenConfig.decimals,
      isNative: false,
    });
  }

  return targets.sort((a, b) => {
    if (a.isNative && !b.isNative) return -1;
    if (!a.isNative && b.isNative) return 1;
    return a.tokenKey.localeCompare(b.tokenKey);
  });
}

export async function resolveWalletProfileWithBalances(
  config?: SolpayConfig,
): Promise<WalletProfileWithBalances> {
  const cfg = config ?? loadConfig();
  const profile = resolveWalletProfile(cfg);
  const rpc = new SolanaRpc(cfg.rpcUrl);

  const targets = collectBalanceTargets(cfg);
  const balances: WalletBalanceEntry[] = [];

  for (const target of targets) {
    if (target.isNative) {
      try {
        const lamports = await rpc.getBalance(profile.pubkey);
        const sol = lamports / 1_000_000_000;
        balances.push({
          tokenKey: target.tokenKey,
          symbol: target.symbol,
          name: target.name,
          cluster: profile.cluster,
          kind: "native",
          mint: target.mint,
          decimals: target.decimals,
          balance: {
            raw: lamports.toString(),
            formatted: `${sol.toFixed(9)} SOL`,
          },
        });
      } catch (error) {
        balances.push({
          tokenKey: target.tokenKey,
          symbol: target.symbol,
          name: target.name,
          cluster: profile.cluster,
          kind: "native",
          mint: target.mint,
          decimals: target.decimals,
          error: renderError(error),
        });
      }
    } else {
      try {
        const bal = await rpc.getTokenBalance(profile.pubkey, target.mint);
        balances.push({
          tokenKey: target.tokenKey,
          symbol: target.symbol,
          name: target.name,
          cluster: profile.cluster,
          kind: "spl",
          mint: target.mint,
          decimals: target.decimals,
          balance: {
            raw: bal.amount,
            formatted: `${bal.uiAmount ?? bal.amount} ${target.symbol}`,
          },
        });
      } catch (error) {
        balances.push({
          tokenKey: target.tokenKey,
          symbol: target.symbol,
          name: target.name,
          cluster: profile.cluster,
          kind: "spl",
          mint: target.mint,
          decimals: target.decimals,
          error: renderError(error),
        });
      }
    }
  }

  return {
    ...profile,
    balances,
  };
}

export function formatWalletProfileText(
  profile: WalletProfile | WalletProfileWithBalances,
): string {
  const lines = [
    `Public Key: ${profile.pubkey}`,
    `Cluster: ${profile.clusterName} (${profile.cluster})`,
    `RPC URL: ${profile.rpcUrl}`,
    profile.agentKeyId ? `Agent Key ID: ${profile.agentKeyId}` : null,
    profile.vaultKeyId ? `Vault Key ID: ${profile.vaultKeyId}` : null,
    profile.policyAttachment ? `Policy Attachment: ${profile.policyAttachment}` : null,
    profile.policyNote ? `Policy Note: ${profile.policyNote}` : null,
    profile.networkScope ? `Network Scope: ${profile.networkScope}` : null,
    profile.assetScope ? `Asset Scope: ${profile.assetScope}` : null,
    profile.recipientScope ? `Recipient Scope: ${profile.recipientScope}` : null,
    profile.attachedPolicyIds?.length
      ? `Attached Policy IDs: ${profile.attachedPolicyIds.join(", ")}`
      : null,
  ];

  if ("balances" in profile && Array.isArray(profile.balances) && profile.balances.length > 0) {
    lines.push("Balances:");
    lines.push(
      ...profile.balances.map((bal) => {
        const label = `${bal.symbol} (${bal.kind === "native" ? "native" : bal.mint.slice(0, 8) + "..."})`;
        if (bal.error) return `- ${label}: error: ${bal.error}`;
        return `- ${label}: ${bal.balance?.formatted ?? "0"}`;
      }),
    );
  }

  return lines.filter((line): line is string => Boolean(line)).join("\n");
}
