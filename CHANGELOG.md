# Changelog

## [0.1.0] — 2026-03-19

### Added
- Initial implementation of AgentPay Solana SDK
- Rust workspace with 9 crates: vault-domain, vault-policy, vault-signer, vault-daemon, vault-transport-unix, vault-sdk-agent, vault-cli-admin, vault-cli-agent, vault-cli-daemon
- Ed25519 software signer with key generation, signing, export/import
- Policy engine: per-tx, daily, weekly limits; manual approval; daily tx count; priority fee/compute unit caps; destination overrides
- Encrypted persistence: XChaCha20-Poly1305 + Argon2id
- Daemon with auth, lockout, agent management, lease system, signing pipeline
- Unix socket IPC with length-prefixed JSON protocol
- TypeScript CLI (`solpay`) with Commander.js
- Commands: admin setup/reset/tui/token/approve/reject/backup/restore, wallet, balance, transfer, transfer-native, broadcast, config, status, bitrefill
- Config system with builtin clusters (mainnet/devnet) and tokens (USD1/USDC/SOL)
- RPC wrapper for @solana/web3.js with balance, token, ATA, blockhash, priority fee methods
- Transaction builder: VersionedTransaction V0, SOL transfers, SPL transfers, ATA auto-creation, priority fee auto-detect
- Bitrefill plugin with search, product, and buy commands
- Relay server (Hono) for remote manual approval workflows
- Web approval console (React)
- OpenClaw skill pack (skills/solpay/SKILL.md)
- Installer script (curl | bash)
- ratatui-based TUI policy editor
- 39 Rust tests + 20+ TypeScript integration tests
