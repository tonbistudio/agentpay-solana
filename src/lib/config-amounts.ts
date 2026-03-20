/**
 * Config amount parsing — converts human-readable amounts (e.g., "10 USD1")
 * to base units (lamports / smallest SPL token units) using token decimals.
 *
 * Solana equivalents:
 * - SOL: 9 decimals (1 SOL = 1_000_000_000 lamports)
 * - SPL tokens like USD1, USDC: 6 decimals
 */

import type { SolpayConfig, TokenConfig } from "../../packages/config/src/config.js";
import { BUILTIN_TOKENS } from "../../packages/config/src/builtins.js";

const U128_MAX = (1n << 128n) - 1n;

export interface ResolvedAssetMetadata {
  assetId: string;
  decimals: number;
  symbol: string;
}

export interface RustAmountOutputShape {
  command: string;
  cluster: string;
  asset: string;
  counterparty: string;
  amount_lamports: string;
  estimated_max_fee_lamports?: string;
  tx_type?: string;
  signature_base58?: string;
  raw_tx_base64?: string;
  tx_signature?: string;
}

function normalizeMintAddress(value: string): string {
  return value.trim();
}

function isAllZeroDigits(value: string): boolean {
  return value.split("").every((character) => character === "0" || character === ".");
}

export function normalizePositiveDecimalInput(value: string, label: string): string {
  const normalized = value.trim();
  if (!normalized) {
    throw new Error(`${label} is required`);
  }
  if (!/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/u.test(normalized)) {
    throw new Error(`${label} must be a positive decimal string`);
  }
  if (isAllZeroDigits(normalized)) {
    throw new Error(`${label} must be greater than zero`);
  }
  return normalized;
}

/**
 * Parse a decimal string into the smallest unit for the given number of decimals.
 * Equivalent to viem's parseUnits but without the dependency.
 */
function parseUnits(value: string, decimals: number): bigint {
  const [integerPart, fractionalPart = ""] = value.split(".");
  if (fractionalPart.length > decimals) {
    throw new RangeError(
      `fractional component exceeds ${decimals} digits`,
    );
  }
  const paddedFractional = fractionalPart.padEnd(decimals, "0");
  return BigInt(`${integerPart}${paddedFractional}`);
}

/**
 * Format a base-unit bigint back into a human-readable decimal string.
 * Equivalent to viem's formatUnits but without the dependency.
 */
function formatUnits(value: bigint, decimals: number): string {
  const str = value.toString().padStart(decimals + 1, "0");
  const integerPart = str.slice(0, str.length - decimals);
  const fractionalPart = str.slice(str.length - decimals).replace(/0+$/u, "");
  return fractionalPart ? `${integerPart}.${fractionalPart}` : integerPart;
}

export function resolveSplTokenAsset(
  config: SolpayConfig,
  mintAddress: string,
): ResolvedAssetMetadata {
  const normalizedMint = normalizeMintAddress(mintAddress);

  // Check configured tokens
  for (const [key, token] of Object.entries(config.tokens ?? {})) {
    if (normalizeMintAddress(token.mint) === normalizedMint) {
      return {
        assetId: `spl:${mintAddress}`,
        decimals: token.decimals,
        symbol: key.toUpperCase(),
      };
    }
  }

  // Check builtins
  for (const builtin of BUILTIN_TOKENS) {
    if (builtin.mint !== "native" && normalizeMintAddress(builtin.mint) === normalizedMint) {
      return {
        assetId: `spl:${mintAddress}`,
        decimals: builtin.decimals,
        symbol: builtin.key.toUpperCase(),
      };
    }
  }

  throw new Error(
    `token ${mintAddress} is not configured; save it first so decimals can be inferred`,
  );
}

export function resolveNativeSolAsset(): ResolvedAssetMetadata {
  return {
    assetId: "native_sol",
    decimals: 9,
    symbol: "SOL",
  };
}

export function parseConfiguredAmount(
  value: string,
  decimals: number,
  label = "amount",
): bigint {
  const normalized = value.trim();
  if (!normalized) {
    throw new Error(`${label} is required`);
  }
  const decimalMatch = /^(?:0|[1-9][0-9]*)(?:\.([0-9]+))?$/u.exec(normalized);
  if (!decimalMatch || (decimalMatch[1]?.length ?? 0) > decimals) {
    throw new Error(
      `${label} must be a positive decimal amount with at most ${decimals} fractional digits`,
    );
  }

  let parsed: bigint;
  try {
    parsed = parseUnits(normalized, decimals);
  } catch {
    throw new Error(
      `${label} must be a positive decimal amount with at most ${decimals} fractional digits`,
    );
  }

  if (parsed <= 0n) {
    throw new Error(`${label} must be greater than zero`);
  }
  if (parsed > U128_MAX) {
    throw new Error(`${label} is too large`);
  }

  return parsed;
}

export function formatConfiguredAmount(value: bigint | string, decimals: number): string {
  const amount = typeof value === "bigint" ? value : BigInt(value);
  return formatUnits(amount, decimals);
}

export function normalizeAgentAmountOutput(
  output: RustAmountOutputShape,
  asset: ResolvedAssetMetadata,
) {
  return {
    command: output.command,
    cluster: output.cluster,
    asset: asset.symbol,
    assetId: output.asset,
    counterparty: output.counterparty,
    amount: formatConfiguredAmount(output.amount_lamports, asset.decimals),
    decimals: asset.decimals,
    estimated_max_fee_lamports: output.estimated_max_fee_lamports,
    tx_type: output.tx_type,
    signature_base58: output.signature_base58,
    raw_tx_base64: output.raw_tx_base64,
    tx_signature: output.tx_signature,
  };
}

export function rewriteAmountPolicyErrorMessage(
  message: string,
  asset: ResolvedAssetMetadata,
): string {
  const formatAmount = (value: string) =>
    `${formatConfiguredAmount(value, asset.decimals)} ${asset.symbol}`;

  return message
    .replace(
      /per transaction max (\d+) < requested (\d+)/gu,
      (_match, maxAmountBase: string, requestedAmountBase: string) =>
        `per transaction max ${formatAmount(maxAmountBase)} < requested ${formatAmount(requestedAmountBase)}`,
    )
    .replace(
      /window usage (\d+) \+ requested (\d+) > max (\d+)/gu,
      (_match, usedAmountBase: string, requestedAmountBase: string, maxAmountBase: string) =>
        `window usage ${formatAmount(usedAmountBase)} + requested ${formatAmount(requestedAmountBase)} > max ${formatAmount(maxAmountBase)}`,
    )
    .replace(
      /requires manual approval for requested amount (\d+) within range (None|Some\((\d+)\))\.\.=(\d+)/gu,
      (
        _match,
        requestedAmountBase: string,
        minAmountLiteral: string,
        minAmountValue: string | undefined,
        maxAmountBase: string,
      ) => {
        const minAmountDisplay =
          minAmountLiteral === "None" ? "None" : `Some(${formatAmount(minAmountValue ?? "0")})`;
        return `requires manual approval for requested amount ${formatAmount(requestedAmountBase)} within range ${minAmountDisplay}..=${formatAmount(maxAmountBase)}`;
      },
    );
}
