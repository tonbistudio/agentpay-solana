/**
 * Rust binary spawn configuration — standard spawn options (env vars, PATH,
 * working directory) for Rust binary invocations.
 *
 * Solana version: uses solpay-admin, solpay-daemon, solpay-agent binary names.
 * Handles vault password and agent auth token relay via stdin / env scrubbing.
 */

export interface RunRustBinaryOptions {
  stdin?: string;
  scrubSensitiveEnv?: boolean;
  preSuppliedSecretStdin?: "vaultPassword" | "agentAuthToken";
}

const SENSITIVE_ENV_KEYS = ["SOLPAY_AGENT_AUTH_TOKEN", "SOLPAY_VAULT_PASSWORD"] as const;

function buildChildEnv(scrubSensitiveEnv: boolean): NodeJS.ProcessEnv {
  if (!scrubSensitiveEnv) {
    return process.env;
  }

  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of SENSITIVE_ENV_KEYS) {
    delete env[key];
  }
  return env;
}

function supportsVaultPasswordRelay(binaryName: string): boolean {
  return binaryName === "solpay-admin" || binaryName === "solpay-daemon";
}

function supportsAgentAuthRelay(binaryName: string): boolean {
  return binaryName === "solpay-agent";
}

function hasFlag(args: string[], flag: string): boolean {
  return args.includes(flag);
}

export async function prepareSpawnOptions(
  binaryName: "solpay-daemon" | "solpay-admin" | "solpay-agent",
  args: string[],
  options: RunRustBinaryOptions,
): Promise<{
  args: string[];
  stdin?: string;
  env: NodeJS.ProcessEnv;
}> {
  let stdin = options.stdin;
  let scrubSensitiveEnv = options.scrubSensitiveEnv ?? false;
  const preparedArgs = [...args];
  const preSuppliedSecretStdin = options.preSuppliedSecretStdin;

  if (preSuppliedSecretStdin && stdin === undefined) {
    throw new Error("preSuppliedSecretStdin requires an explicit stdin payload");
  }

  if (supportsVaultPasswordRelay(binaryName)) {
    if (preSuppliedSecretStdin === "vaultPassword") {
      if (!hasFlag(preparedArgs, "--vault-password-stdin")) {
        throw new Error(
          "preSuppliedSecretStdin=vaultPassword requires --vault-password-stdin in args",
        );
      }
      scrubSensitiveEnv = true;
    }
    // Note: In the Solana version, vault password relay is handled directly
    // by the Rust binaries via --vault-password-stdin. The TS layer just
    // ensures the env is scrubbed when a pre-supplied secret is in use.
  }

  if (supportsAgentAuthRelay(binaryName)) {
    if (preSuppliedSecretStdin === "agentAuthToken") {
      if (!hasFlag(preparedArgs, "--agent-auth-token-stdin")) {
        throw new Error(
          "preSuppliedSecretStdin=agentAuthToken requires --agent-auth-token-stdin in args",
        );
      }
      scrubSensitiveEnv = true;
    }
  }

  return {
    args: preparedArgs,
    stdin,
    env: buildChildEnv(scrubSensitiveEnv),
  };
}
