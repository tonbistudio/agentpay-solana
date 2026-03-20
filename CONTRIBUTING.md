# Contributing to AgentPay Solana SDK

## Setup

1. Clone the repo
2. Install Rust (stable) and Node.js 20+
3. `pnpm install`
4. `cargo build --workspace`
5. `npx tsup`

## Running Tests

```bash
# All tests
cargo test --workspace
node --import tsx --test test/*.ts

# Or use the unified script
node scripts/run-tests-isolated.mjs
```

## Code Style

- **Rust**: `cargo fmt`, standard rustfmt conventions
- **TypeScript**: `npx biome check --write .`
- Commit messages: imperative mood, short first line

## Architecture

- Domain types in `vault-domain` (no IO, no async)
- Policy engine in `vault-policy` (pure functions)
- Signing in `vault-signer` (Ed25519 only)
- State management in `vault-daemon`
- IPC in `vault-transport-unix`
- Transaction building in TypeScript (`src/lib/asset-broadcast.ts`)

## Pull Requests

- One feature/fix per PR
- Include tests for new functionality
- Ensure `cargo test --workspace` and TS tests pass
- Update CHANGELOG.md for user-facing changes
