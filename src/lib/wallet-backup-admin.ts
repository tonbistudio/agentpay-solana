/**
 * Admin-level wallet backup export for Solana AgentPay.
 *
 * Exports an encrypted wallet backup by calling the Rust admin binary to
 * extract the vault private key, then encrypting it with a user-provided
 * backup password.
 *
 * Requires admin authentication (vault password) to access the private key.
 */
import { loadConfig, type SolpayConfig } from "../../packages/config/src/config.js";
import { spawnRustBinary } from "./rust.js";
import { readWalletState } from "./wallet-state.js";
import {
  createEncryptedWalletBackup,
  type WalletBackupSummary,
  writeEncryptedWalletBackupFile,
} from "./wallet-backup.js";

interface ExportVaultPrivateKeyAdminOutput {
  vault_key_id: string;
  vault_private_key: string;
  vault_public_key: string;
}

export interface ExportEncryptedWalletBackupOptions {
  daemonSocket: string;
  vaultPassword: string;
  backupPassword: string;
  outputPath: string;
  overwrite?: boolean;
}

export interface ExportEncryptedWalletBackupDeps {
  loadConfig?: () => SolpayConfig;
  spawnRustBinary?: typeof spawnRustBinary;
  readWalletState?: typeof readWalletState;
}

export function buildExportVaultPrivateKeyAdminArgs(input: {
  daemonSocket: string;
}): string[] {
  return [
    "--json",
    "--quiet",
    "--vault-password-stdin",
    "--daemon-socket",
    input.daemonSocket,
    "export-vault-private-key",
  ];
}

export async function exportEncryptedWalletBackup(
  options: ExportEncryptedWalletBackupOptions,
  deps: ExportEncryptedWalletBackupDeps = {},
): Promise<WalletBackupSummary & { outputPath: string }> {
  const config = (deps.loadConfig ?? loadConfig)();
  const walletState = (deps.readWalletState ?? readWalletState)();

  if (!walletState) {
    throw new Error(
      "wallet state is required before exporting a backup; run 'solpay admin setup' first",
    );
  }

  const runBinary = deps.spawnRustBinary ?? spawnRustBinary;
  const result = await runBinary(
    "vault-cli-admin",
    buildExportVaultPrivateKeyAdminArgs({ daemonSocket: options.daemonSocket }),
    {
      env: {
        ...process.env,
      },
      stdinData: options.vaultPassword,
    },
  );
  if (result.exitCode !== 0) {
    const errMsg = result.stderr.trim() || result.stdout.trim();
    throw new Error(`vault-cli-admin export-vault-private-key failed: ${errMsg}`);
  }

  let exported: ExportVaultPrivateKeyAdminOutput;
  try {
    exported = JSON.parse(result.stdout.trim());
  } catch {
    throw new Error(
      "vault-cli-admin export-vault-private-key returned invalid JSON output",
    );
  }

  const backup = createEncryptedWalletBackup({
    secretKeyHex: exported.vault_private_key,
    pubkey: walletState.pubkey,
    vaultPublicKey: exported.vault_public_key,
    sourceVaultKeyId: exported.vault_key_id,
    password: options.backupPassword,
  });

  const outputPath = writeEncryptedWalletBackupFile(options.outputPath, backup, {
    overwrite: options.overwrite ?? false,
  });

  return {
    outputPath,
    createdAt: backup.createdAt,
    pubkey: backup.wallet.pubkey,
    vaultPublicKey: backup.wallet.vaultPublicKey,
    sourceVaultKeyId: backup.wallet.sourceVaultKeyId,
  };
}
