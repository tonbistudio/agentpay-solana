# AgentPay Solana SDK

## Project Structure

- **Rust workspace** (`Cargo.toml`): 9 crates in `crates/` — domain types, policy engine, signer, daemon, transport, agent SDK, CLI binaries
- **TypeScript monorepo** (`package.json`): config + RPC packages in `packages/`, CLI in `src/`, apps in `apps/`
- **Binary name**: `solpay` (TypeScript CLI), `solpay-daemon`, `solpay-admin`, `solpay-agent` (Rust)

## Build Commands

```bash
# Rust
cargo build --workspace
cargo test --workspace

# TypeScript
pnpm install
npx tsup          # Build CLI
node dist/cli.cjs --help

# Full test suite
node scripts/run-tests-isolated.mjs
```

## Key Architecture

- Daemon holds keys in Rust process, signs via Ed25519
- TypeScript CLI builds unsigned VersionedTransaction V0, sends message bytes to daemon
- Daemon evaluates policy, signs, returns 64-byte signature
- TS reconstructs signed tx and broadcasts via RPC
- No nonces (Solana uses recent blockhash, not sequential nonces)
- XChaCha20-Poly1305 + Argon2id for encrypted persistence (same as EVM SDK)

## Coding Conventions

- Rust: standard `rustfmt`, `thiserror` for errors, `serde` for serialization
- TypeScript: Biome for formatting/linting, ESM modules, Node 20+
- Amounts in Rust use `u128` (matches EVM convention), amounts in TS use `number` (JS safe for Solana amounts)
- All addresses are Base58-encoded Solana public keys (32 bytes)

## Testing

- Rust: in-crate `#[cfg(test)]` modules
- TypeScript: `node --test` (Node.js built-in test runner) in `test/`
- RPC tests require network (devnet)
