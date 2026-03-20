# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Build & Development Commands

```bash
# Install dependencies
pnpm install

# Build everything (Turbo + tsup CLI bundle)
npm run build

# Build TypeScript CLI only
npx tsup

# Build Rust binaries
npm run build:rust

# TypeScript type checking
npm run typecheck

# Lint (Biome)
npm run lint
npm run lint:fix          # auto-fix

# Run all TypeScript integration tests
npm run test

# Run a single TypeScript test
node --experimental-strip-types --test test/<file>.test.ts

# Run Rust tests
cargo test --workspace

# Run a single Rust crate's tests
cargo test -p vault-domain
```

## Architecture

This is a monorepo for a macOS local signing daemon with policy enforcement, ported from the EVM AgentPay SDK to Solana. The system has two language layers: Rust handles Ed25519 cryptography, policy evaluation, and daemon operations; TypeScript handles CLI orchestration, configuration, and Solana transaction building.

### How the layers interact

The TypeScript CLI (`src/cli.ts`) is the user-facing entry point (`solpay`). It spawns Rust binaries (`vault-cli-admin`, `vault-cli-agent`, `vault-cli-daemon`) as child processes for security-critical operations. The Rust daemon runs persistently and communicates via Unix domain sockets. The TypeScript side builds unsigned `VersionedTransaction` V0 objects, extracts the message bytes, encodes them as Base58, and sends them to the Rust daemon for signing. The daemon evaluates policy, signs with Ed25519, and returns a 64-byte signature. The TS layer then reconstructs the signed transaction and broadcasts via Solana RPC.

```
TypeScript CLI (src/cli.ts)
    | spawns Rust binaries
    v
Rust CLIs (vault-cli-*)
    | Unix socket
    v
Daemon (vault-daemon)
    | Ed25519 signing
    v
TypeScript reconstructs signed VersionedTransaction -> Solana RPC broadcast
```

### Rust crates (crates/)

Organized in dependency layers:

- **Domain** (`vault-domain`): Core types -- `AgentAction`, `SignRequest`, `SpendingPolicy`, `ManualApprovalRequest`. No transport or IO dependencies.
- **Policy** (`vault-policy`): Policy evaluation engine consuming domain types.
- **Signer** (`vault-signer`): Signing backends -- macOS Secure Enclave, software Ed25519, TEE. Uses ed25519-dalek for signatures.
- **Daemon** (`vault-daemon`): Authorization pipeline, encrypted state persistence (XChaCha20-Poly1305 + Argon2id), nonce management. Transport-agnostic.
- **Transport** (`vault-transport-unix`): Wire protocol over Unix domain sockets with 256KB max body.
- **SDK** (`vault-sdk-agent`): Agent-side client with `AgentOperations` trait (`sign()`, `transfer()`, `broadcast_tx()`).
- **CLIs** (`vault-cli-admin`, `vault-cli-agent`, `vault-cli-daemon`): Binary entry points using clap.

### TypeScript packages (packages/)

- **config** (`packages/config/`): Cluster/network configuration, token profiles (USD1, USDC, SOL), RPC URLs, builtin cluster definitions
- **rpc** (`packages/rpc/`): Solana RPC via @solana/web3.js -- balance queries, tx broadcast, priority fee estimation

### CLI library (src/lib/)

TypeScript modules organizing CLI functionality:

- `admin-setup.ts`: Admin vault management (setup, reset, tui, token policies, approval commands, backup, restore)
- `agent-auth.ts`: Agent authentication token resolution (stdin, argv, keychain, config, env sources)
- `agent-auth-token.ts`: Token validation and normalization
- `agent-auth-clear.ts`: Agent auth token cleanup
- `keychain.ts`: macOS Keychain integration (store/read/delete agent auth tokens and daemon passwords)
- `transfer.ts`: SPL token transfers, native SOL transfers, and raw transaction broadcast
- `asset-broadcast.ts`: Transaction building (SPL transfers, native transfers, priority fee detection, signed tx reconstruction)
- `signed-tx.ts`: Signed transaction broadcast and confirmation
- `base58.ts`: Minimal Base58 encoder/decoder (Bitcoin alphabet, matches @solana/web3.js and Rust bs58)
- `wallet-state.ts`: Wallet state reader (~/.solpay/wallet.json -- pubkey + cluster)
- `wallet.ts`: Wallet display commands
- `balance.ts`: Balance checking
- `status.ts`: Wallet and daemon health reporting
- `config-mutation.ts`: Config file mutations
- `config-amounts.ts`: Amount parsing (human-readable to base units) and policy error rewriting
- `bitrefill.ts`: Bitrefill payment method mapping (solana -> native SOL, usdc_solana -> USDC-SPL)
- `bitrefill-cli.ts`: Bitrefill CLI subcommands
- `rust.ts`: Rust binary spawning

### Solana-specific differences from EVM

- Ed25519 signatures (64 bytes) instead of ECDSA/secp256k1 (65 bytes r+s+v)
- Base58-encoded addresses (32-byte public keys) instead of 0x-prefixed hex (20-byte addresses)
- Clusters (mainnet, devnet) instead of chain IDs (1, 56, 8453)
- Recent blockhash for tx freshness instead of sequential nonces
- VersionedTransaction V0 with address lookup tables instead of EIP-1559/EIP-2718 typed transactions
- SPL Token Program for token transfers instead of ERC-20 contract calls
- Associated Token Accounts (ATAs) -- may need creation before first transfer
- Lamports (10^9 per SOL) instead of wei (10^18 per ETH)
- SOL for gas fees instead of ETH/BNB
- Token decimals: USD1 and USDC use 6 decimals on Solana (vs 18 on EVM)

## Monorepo Tooling

- **pnpm 9.14** workspaces (`packages/*`)
- **Turbo** for task orchestration with caching (`turbo.json`)
- **tsup** bundles the CLI to `dist/cli.cjs` (CJS, node20 target, with shebang)
- **Cargo** workspace for Rust crates
- **Biome** for formatting/linting
- **Rust 1.87.0+** minimum required

## Testing

- **TypeScript integration tests** (`test/`): Node.js built-in `test` module (`import { describe, it } from "node:test"` with `import * as assert from "node:assert/strict"`). Tests use `.test.ts` extension. Run with `npm run test` or `node --experimental-strip-types --test test/<file>.test.ts`.
- **Rust tests**: Standard `cargo test`. Domain model, policy engine, and signer tests.
- **Test conventions**: Tests are self-contained and do not require external services. Mock where needed. Use temp directories for file system tests and clean up in `finally` blocks.

## Key Conventions

- The CLI output is `dist/cli.cjs` -- a single CJS bundle despite the project being ESM (`"type": "module"`)
- Rust binaries install to `~/.solpay/bin/`
- Config directory: `~/.solpay/`
- Wallet state file: `~/.solpay/wallet.json` (pubkey + cluster)
- Config file: `~/.solpay/config.json`
- macOS-specific: LaunchDaemon management, System Keychain storage
- Security-sensitive memory uses `zeroize` in Rust
- XChaCha20-Poly1305 + Argon2id for encrypted persistence (same as EVM SDK)
- All addresses are Base58-encoded Solana public keys (32 bytes)
- Amounts in Rust use `u128`, amounts in TS use `bigint` for precise base-unit math (parseConfiguredAmount/formatConfiguredAmount)
- Builtin tokens: USD1 (mint: USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB, 6 decimals), USDC (mint: EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v, 6 decimals), SOL (native, 9 decimals)
- Builtin clusters: mainnet (https://api.mainnet-beta.solana.com), devnet (https://api.devnet.solana.com)

## Instructions

- **Always** switch to _Plan Mode_ whenever a complex task is being requested (3 or more steps in achieving it qualifies a task as being complex)
- **Consistency is key**, always write new code in the style of the already existing code, following the already available patterns
