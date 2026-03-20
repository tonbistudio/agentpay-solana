/**
 * Bootstrap credentials management for Solana AgentPay.
 *
 * Store/retrieve bootstrap secrets created during wallet setup.
 * The bootstrap JSON file contains the agent key ID, auth token,
 * vault key ID, vault public key, and policy metadata.
 *
 * Adapts the EVM bootstrap credentials to Solana:
 * - Base58 vault public keys instead of hex
 * - Cluster scope instead of network/chain scope
 * - Lamport-denominated policy limits instead of wei
 * - ~/.solpay/ directory structure
 */
import fs from "node:fs";
import path from "node:path";

const PRIVATE_FILE_MODE = 0o600;
const REDACTED_SECRET_PLACEHOLDER = "<redacted>";
const MAX_BOOTSTRAP_FILE_BYTES = 256 * 1024;

export interface BootstrapAgentCredentials {
  agentKeyId: string;
  agentAuthToken: string;
  sourcePath: string;
}

export interface BootstrapCredentialsCleanupResult {
  sourcePath: string;
}

export interface BootstrapCredentialsCleanupFailureResult
  extends BootstrapCredentialsCleanupResult {
  action: "failed";
  error: string;
}

export type BootstrapCredentialsBestEffortCleanupResult =
  | (BootstrapCredentialsCleanupResult & {
      action: "deleted" | "redacted" | "missing";
    })
  | BootstrapCredentialsCleanupFailureResult;

export interface BootstrapSetupFileContents {
  summary: BootstrapSetupSummary;
  credentials: BootstrapAgentCredentials;
}

export interface BootstrapSetupSummary {
  sourcePath: string;
  leaseId: string;
  leaseExpiresAt: string;
  vaultKeyId: string;
  vaultPublicKey: string;
  vaultPrivateKey: string | null;
  agentKeyId: string;
  clusterScope: string | null;
  assetScope: string | null;
  recipientScope: string | null;
  policyAttachment: string;
  attachedPolicyIds: string[];
  policyNote: string;
  perTxMaxLamports: string | null;
  dailyMaxLamports: string | null;
  weeklyMaxLamports: string | null;
  dailyMaxTxCount: string | null;
  perTxMaxPriorityFee: string | null;
  perTxPolicyId: string | null;
  dailyPolicyId: string | null;
  weeklyPolicyId: string | null;
}

function renderError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function resolveInputPath(inputPath: string): string {
  const normalized = inputPath.trim();
  if (!normalized) throw new Error("bootstrap credentials file path is required");
  return path.resolve(normalized);
}

function assertJsonRecord(
  value: unknown,
  label: string,
): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must contain a JSON object`);
  }
  return value as Record<string, unknown>;
}

function readRequiredString(
  payload: Record<string, unknown>,
  fieldNames: string[],
  label: string,
  options: { trim?: boolean } = {},
): string {
  for (const fieldName of fieldNames) {
    const value = payload[fieldName];
    if (typeof value !== "string") continue;
    const normalized = options.trim === false ? value : value.trim();
    if (normalized.length > 0) return normalized;
    break;
  }
  throw new Error(`${label} is required in bootstrap credentials file`);
}

function readOptionalString(
  payload: Record<string, unknown>,
  fieldNames: string[],
): string | null {
  for (const fieldName of fieldNames) {
    const value = payload[fieldName];
    if (value === undefined || value === null) continue;
    if (typeof value !== "string") {
      throw new Error(`${fieldName} must be a string in bootstrap credentials file`);
    }
    const normalized = value.trim();
    return normalized.length > 0 ? normalized : null;
  }
  return null;
}

function readOptionalBoolean(
  payload: Record<string, unknown>,
  fieldNames: string[],
): boolean | null {
  for (const fieldName of fieldNames) {
    const value = payload[fieldName];
    if (value === undefined) continue;
    if (typeof value !== "boolean") {
      throw new Error(`${fieldName} must be a boolean in bootstrap credentials file`);
    }
    return value;
  }
  return null;
}

function readOptionalStringArray(
  payload: Record<string, unknown>,
  fieldNames: string[],
): string[] {
  for (const fieldName of fieldNames) {
    const value = payload[fieldName];
    if (value === undefined || value === null) continue;
    if (!Array.isArray(value) || value.some((e) => typeof e !== "string")) {
      throw new Error(`${fieldName} must be an array of strings in bootstrap credentials file`);
    }
    return value.map((e) => e.trim()).filter((e) => e.length > 0);
  }
  return [];
}

function readBootstrapPayload(resolvedPath: string): Record<string, unknown> {
  const stats = fs.lstatSync(resolvedPath);
  if (stats.isSymbolicLink()) {
    throw new Error(`bootstrap credentials file '${resolvedPath}' must not be a symlink`);
  }
  if (!stats.isFile()) {
    throw new Error(`bootstrap credentials file '${resolvedPath}' must be a regular file`);
  }
  if (stats.size > MAX_BOOTSTRAP_FILE_BYTES) {
    throw new Error(
      `bootstrap credentials file '${resolvedPath}' must not exceed ${MAX_BOOTSTRAP_FILE_BYTES} bytes`,
    );
  }

  const raw = fs.readFileSync(resolvedPath, "utf8");
  return assertJsonRecord(JSON.parse(raw), `bootstrap credentials file '${resolvedPath}'`);
}

function parseBootstrapAgentCredentialsPayload(
  payload: Record<string, unknown>,
  sourcePath: string,
): BootstrapAgentCredentials {
  const redacted = readOptionalBoolean(payload, [
    "agent_auth_token_redacted",
    "agentAuthTokenRedacted",
  ]);
  if (redacted === true) {
    throw new Error(
      "bootstrap credentials file contains a redacted agent auth token; rerun 'solpay admin setup --print-agent-auth-token'",
    );
  }

  const agentKeyId = readRequiredString(
    payload,
    ["agent_key_id", "agentKeyId"],
    "agent_key_id",
  );
  const rawAgentAuthToken = readRequiredString(
    payload,
    ["agent_auth_token", "agentAuthToken"],
    "agent_auth_token",
    { trim: false },
  );

  if (rawAgentAuthToken === "<redacted>") {
    throw new Error(
      "bootstrap credentials file contains a redacted agent auth token; rerun 'solpay admin setup --print-agent-auth-token'",
    );
  }

  return {
    agentKeyId,
    agentAuthToken: rawAgentAuthToken.trim(),
    sourcePath,
  };
}

function parseBootstrapSetupSummaryPayload(
  payload: Record<string, unknown>,
  sourcePath: string,
): BootstrapSetupSummary {
  const vaultPrivateKey = readOptionalString(payload, [
    "vault_private_key",
    "vaultPrivateKey",
  ]);

  return {
    sourcePath,
    leaseId: readRequiredString(payload, ["lease_id", "leaseId"], "lease_id"),
    leaseExpiresAt: readRequiredString(
      payload,
      ["lease_expires_at", "leaseExpiresAt"],
      "lease_expires_at",
    ),
    vaultKeyId: readRequiredString(
      payload,
      ["vault_key_id", "vaultKeyId"],
      "vault_key_id",
    ),
    vaultPublicKey: readRequiredString(
      payload,
      ["vault_public_key", "vaultPublicKey"],
      "vault_public_key",
    ),
    vaultPrivateKey:
      vaultPrivateKey === REDACTED_SECRET_PLACEHOLDER ? null : vaultPrivateKey,
    agentKeyId: readRequiredString(
      payload,
      ["agent_key_id", "agentKeyId"],
      "agent_key_id",
    ),
    clusterScope: readOptionalString(payload, ["cluster_scope", "clusterScope"]),
    assetScope: readOptionalString(payload, ["asset_scope", "assetScope"]),
    recipientScope: readOptionalString(payload, ["recipient_scope", "recipientScope"]),
    policyAttachment: readRequiredString(
      payload,
      ["policy_attachment", "policyAttachment"],
      "policy_attachment",
    ),
    attachedPolicyIds: readOptionalStringArray(payload, [
      "attached_policy_ids",
      "attachedPolicyIds",
    ]),
    policyNote: readRequiredString(
      payload,
      ["policy_note", "policyNote"],
      "policy_note",
    ),
    perTxMaxLamports: readOptionalString(payload, [
      "per_tx_max_lamports",
      "perTxMaxLamports",
    ]),
    dailyMaxLamports: readOptionalString(payload, [
      "daily_max_lamports",
      "dailyMaxLamports",
    ]),
    weeklyMaxLamports: readOptionalString(payload, [
      "weekly_max_lamports",
      "weeklyMaxLamports",
    ]),
    dailyMaxTxCount: readOptionalString(payload, [
      "daily_max_tx_count",
      "dailyMaxTxCount",
    ]),
    perTxMaxPriorityFee: readOptionalString(payload, [
      "per_tx_max_priority_fee",
      "perTxMaxPriorityFee",
    ]),
    perTxPolicyId: readOptionalString(payload, [
      "per_tx_policy_id",
      "perTxPolicyId",
    ]),
    dailyPolicyId: readOptionalString(payload, [
      "daily_policy_id",
      "dailyPolicyId",
    ]),
    weeklyPolicyId: readOptionalString(payload, [
      "weekly_policy_id",
      "weeklyPolicyId",
    ]),
  };
}

function applyRedactedSecretFields(
  payload: Record<string, unknown>,
): Record<string, unknown> {
  const nextPayload = { ...payload };

  let wroteTokenField = false;
  for (const fieldName of ["agent_auth_token", "agentAuthToken"]) {
    if (fieldName in nextPayload) {
      nextPayload[fieldName] = REDACTED_SECRET_PLACEHOLDER;
      wroteTokenField = true;
    }
  }
  if (!wroteTokenField) {
    nextPayload.agent_auth_token = REDACTED_SECRET_PLACEHOLDER;
  }

  let wroteRedactedField = false;
  for (const fieldName of ["agent_auth_token_redacted", "agentAuthTokenRedacted"]) {
    if (fieldName in nextPayload) {
      nextPayload[fieldName] = true;
      wroteRedactedField = true;
    }
  }
  if (!wroteRedactedField) {
    nextPayload.agent_auth_token_redacted = true;
  }

  let wrotePrivateKeyField = false;
  for (const fieldName of ["vault_private_key", "vaultPrivateKey"]) {
    if (fieldName in nextPayload) {
      nextPayload[fieldName] = REDACTED_SECRET_PLACEHOLDER;
      wrotePrivateKeyField = true;
    }
  }
  if (wrotePrivateKeyField) {
    nextPayload.vault_private_key_redacted = true;
  }

  return nextPayload;
}

export function readBootstrapSetupFile(inputPath: string): BootstrapSetupFileContents {
  const resolvedPath = resolveInputPath(inputPath);
  const payload = readBootstrapPayload(resolvedPath);
  return {
    summary: parseBootstrapSetupSummaryPayload(payload, resolvedPath),
    credentials: parseBootstrapAgentCredentialsPayload(payload, resolvedPath),
  };
}

export function readBootstrapAgentCredentialsFile(
  inputPath: string,
): BootstrapAgentCredentials {
  const resolvedPath = resolveInputPath(inputPath);
  return parseBootstrapAgentCredentialsPayload(
    readBootstrapPayload(resolvedPath),
    resolvedPath,
  );
}

export function readBootstrapSetupSummaryFile(
  inputPath: string,
): BootstrapSetupSummary {
  const resolvedPath = resolveInputPath(inputPath);
  return parseBootstrapSetupSummaryPayload(
    readBootstrapPayload(resolvedPath),
    resolvedPath,
  );
}

export function assertBootstrapSetupSummaryLeaseIsActive(
  summary: Pick<BootstrapSetupSummary, "leaseExpiresAt">,
): void {
  const leaseExpiry = Date.parse(summary.leaseExpiresAt);
  if (!Number.isFinite(leaseExpiry)) {
    throw new Error(
      "bootstrap summary lease_expires_at is not a valid ISO-8601 timestamp",
    );
  }
  if (leaseExpiry <= Date.now()) {
    throw new Error(
      "bootstrap summary lease has expired; rerun 'solpay admin setup --print-agent-auth-token'",
    );
  }
}

export function redactBootstrapAgentCredentialsFile(
  inputPath: string,
): BootstrapCredentialsCleanupResult {
  const resolvedPath = resolveInputPath(inputPath);
  const payload = readBootstrapPayload(resolvedPath);
  const redacted = applyRedactedSecretFields(payload);

  const tempPath = path.join(
    path.dirname(resolvedPath),
    `.${path.basename(resolvedPath)}.tmp-${process.pid}-${Date.now()}`,
  );
  try {
    fs.writeFileSync(tempPath, JSON.stringify(redacted, null, 2) + "\n", {
      encoding: "utf8",
      mode: PRIVATE_FILE_MODE,
      flag: "wx",
    });
    try { fs.chmodSync(tempPath, PRIVATE_FILE_MODE); } catch {}
    fs.renameSync(tempPath, resolvedPath);
    try { fs.chmodSync(resolvedPath, PRIVATE_FILE_MODE); } catch {}
  } finally {
    try {
      if (fs.existsSync(tempPath)) fs.rmSync(tempPath);
    } catch {}
  }

  return { sourcePath: resolvedPath };
}

export function deleteBootstrapAgentCredentialsFile(
  inputPath: string,
): BootstrapCredentialsCleanupResult {
  const resolvedPath = resolveInputPath(inputPath);
  fs.rmSync(resolvedPath);
  return { sourcePath: resolvedPath };
}

export function cleanupBootstrapAgentCredentialsFile(
  inputPath: string,
  action: "deleted" | "redacted",
): BootstrapCredentialsBestEffortCleanupResult {
  const resolvedPath = resolveInputPath(inputPath);

  try {
    fs.lstatSync(resolvedPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { sourcePath: resolvedPath, action: "missing" };
    }
    throw error;
  }

  if (action === "deleted") {
    try {
      deleteBootstrapAgentCredentialsFile(resolvedPath);
      return { sourcePath: resolvedPath, action: "deleted" };
    } catch (error) {
      return {
        sourcePath: resolvedPath,
        action: "failed",
        error: `bootstrap credentials file '${resolvedPath}' delete failed: ${renderError(error)}`,
      };
    }
  }

  try {
    redactBootstrapAgentCredentialsFile(resolvedPath);
    return { sourcePath: resolvedPath, action: "redacted" };
  } catch (redactError) {
    try {
      deleteBootstrapAgentCredentialsFile(resolvedPath);
      return { sourcePath: resolvedPath, action: "deleted" };
    } catch (deleteError) {
      return {
        sourcePath: resolvedPath,
        action: "failed",
        error:
          `bootstrap credentials file '${resolvedPath}' redaction failed: ${renderError(redactError)}; ` +
          `fallback delete also failed: ${renderError(deleteError)}`,
      };
    }
  }
}
