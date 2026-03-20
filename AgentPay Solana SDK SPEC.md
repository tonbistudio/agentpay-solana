# AgentPay Solana SDK Specification

*Created: March 19, 2026*

## Overview

AgentPay Solana SDK brings the AgentPay wallet infrastructure to Solana, enabling AI agents to hold, transfer, and govern USD1 (and other SPL tokens) under policy. This is a direct port of the [EVM AgentPay SDK](https://github.com/worldliberty/agentpay-sdk) to Solana.

**Core Value Proposition:**
> "Self-custodial, policy-aware wallet operations for AI agents on Solana."

## The Gap

World Liberty Financial shipped AgentPay SDK for EVM chains (Ethereum, BSC). USD1 also exists on Solana (`USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB`) with 100M minted, but there is no agent payment infrastructure for it.

| What Exists | What's Missing |
|-------------|----------------|
| AgentPay SDK (EVM) | AgentPay SDK (Solana) |
| USD1 on Ethereum/BSC | USD1 on Solana (exists, no agent tooling) |
| OpenClaw skill pack (EVM) | OpenClaw skill pack (Solana) |

## Design Principles (from AgentPay EVM)

1. **Self-custodial** — Private keys generated and stored locally. No custody by any third party.
2. **Policy before signing** — Every request evaluated against operator-defined spending policies before signing.
3. **Local signing** — All transaction signing occurs locally. Keys never leave the machine.
4. **No telemetry** — Zero data sent to any third party. All state stored locally.
5. **Skill pack cannot move funds** — The skill pack provides instructions but cannot sign or access wallet state.

## Architecture

```
┌────────────────────────────────────────────────────────────┐
│                    AgentPay Solana                          │
│                                                            │
│  ┌──────────────────────────────────────────────────────┐ │
│  │                    CLI (solpay)                       │ │
│  │  - admin setup, transfer, balance, status, etc.      │ │
│  └──────────────────────────────────────────────────────┘ │
│                          │                                 │
│                          ▼                                 │
│  ┌──────────────────────────────────────────────────────┐ │
│  │                  Policy Engine                        │ │
│  │  - Per-tx limits (lamports / token units)            │ │
│  │  - Daily limits                                       │ │
│  │  - Weekly limits                                      │ │
│  │  - Manual approval overlays                          │ │
│  │  - Destination overrides (can only tighten)          │ │
│  └──────────────────────────────────────────────────────┘ │
│                          │                                 │
│                          ▼                                 │
│  ┌──────────────────────────────────────────────────────┐ │
│  │                  Wallet Vault                         │ │
│  │  - Ed25519 keypair (Solana native)                   │ │
│  │  - Encrypted local storage (XChaCha20-Poly1305)      │ │
│  │  - Password-derived key (Argon2id)                   │ │
│  └──────────────────────────────────────────────────────┘ │
│                          │                                 │
│                          ▼                                 │
│  ┌──────────────────────────────────────────────────────┐ │
│  │                Transaction Builder                    │ │
│  │  - SOL transfers                                      │ │
│  │  - SPL token transfers (USD1, USDC, etc.)            │ │
│  │  - Associated Token Account creation                 │ │
│  └──────────────────────────────────────────────────────┘ │
│                          │                                 │
│                          ▼                                 │
│                   Solana RPC                               │
│              (mainnet / devnet)                            │
└────────────────────────────────────────────────────────────┘
```

## Built-in Defaults

### Clusters
| Key | Cluster | RPC URL |
|-----|---------|---------|
| `mainnet` | Mainnet Beta | `https://api.mainnet-beta.solana.com` |
| `devnet` | Devnet | `https://api.devnet.solana.com` |

### Tokens
| Key | Mint Address | Decimals | Description |
|-----|--------------|----------|-------------|
| `usd1` | `USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB` | 6 | World Liberty Financial USD1 |
| `usdc` | `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` | 6 | USDC |
| `sol` | (native) | 9 | Native SOL |

Default for unspecified payments: `mainnet` + `USD1`

## CLI Commands

### Core Commands (mirroring AgentPay EVM)

```bash
# Wallet Management
solpay admin setup                    # First-run wallet setup
solpay admin setup --reuse-existing   # Recover daemon, keep wallet
solpay wallet                         # Show wallet info (pubkey, etc.)
solpay wallet --json                  # JSON output

# Balances
solpay balance                        # All balances (SOL + configured tokens)
solpay balance --token usd1           # Specific token balance
solpay balance --json                 # JSON output

# Transfers
solpay transfer \
  --token usd1 \
  --to <RECIPIENT_PUBKEY> \
  --amount 10 \
  --broadcast                         # SPL token transfer

solpay transfer-native \
  --to <RECIPIENT_PUBKEY> \
  --amount 0.1 \
  --broadcast                         # Native SOL transfer

# Policy Management
solpay admin tui                      # Interactive policy editor
solpay admin token set \
  --token usd1 \
  --per-tx 10 \
  --daily 100 \
  --weekly 700                        # Set token limits

# Manual Approval
solpay admin list-approvals           # List pending approvals
solpay admin approve --id <UUID>      # Approve request
solpay admin reject --id <UUID>       # Reject request

# Maintenance
solpay status                         # Wallet/daemon health
solpay admin reset                    # Discard wallet state
solpay admin backup --output <PATH>   # Export encrypted backup
solpay admin restore --from <PATH>    # Restore from backup

# Config
solpay config show                    # Show current config
solpay config set rpc-url <URL>       # Override RPC
solpay config set cluster devnet      # Switch cluster
```

### Command Parity with AgentPay EVM

| AgentPay EVM | AgentPay Solana | Notes |
|--------------|-----------------|-------|
| `agentpay admin setup` | `solpay admin setup` | Ed25519 instead of secp256k1 |
| `agentpay wallet` | `solpay wallet` | Returns Solana pubkey |
| `agentpay transfer` | `solpay transfer` | SPL token transfer |
| `agentpay transfer-native` | `solpay transfer-native` | SOL transfer |
| `agentpay approve` | N/A | No ERC-20 approval equivalent |
| `agentpay broadcast` | `solpay broadcast` | Raw transaction broadcast |
| `agentpay admin tui` | `solpay admin tui` | Same policy concepts |
| `agentpay rpc balance` | `solpay balance` | Simplified |

## Policy Engine

### Policy Types (same as EVM)

1. **PerTxMaxSpending** — Maximum per single transaction
2. **DailyMaxSpending** — Rolling 24-hour limit
3. **WeeklyMaxSpending** — Rolling 7-day limit
4. **ManualApproval** — Pause for human review within amount range
5. **DailyMaxTxCount** — Transaction count limit

### Policy Evaluation

- All applicable policies must pass independently
- If any policy denies, request is denied
- Requests outside all policy scopes hit `NoApplicablePolicies` and are denied
- Spend windows are signing-budget controls (count at sign time, not settlement)

### Destination Overrides

- Can only tighten limits, never relax
- Specify per-recipient pubkey rules

## Configuration

### Config File Location
- macOS/Linux: `~/.solpay/config.json`
- Windows: `%USERPROFILE%\.solpay\config.json`

### Config Schema

```json
{
  "cluster": "mainnet",
  "rpcUrl": "https://api.mainnet-beta.solana.com",
  "tokens": {
    "usd1": {
      "mint": "USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB",
      "decimals": 6,
      "policy": {
        "perTx": 10,
        "daily": 100,
        "weekly": 700
      }
    }
  },
  "manualApproval": [
    {
      "token": "usd1",
      "minAmount": 50,
      "maxAmount": 500,
      "recipients": ["*"]
    }
  ],
  "destinationOverrides": []
}
```

### Vault File Location
- `~/.solpay/vault.enc` — Encrypted keypair storage
- Encryption: XChaCha20-Poly1305 with Argon2id key derivation (same as EVM AgentPay)

## Wallet Security

### Key Generation
- Ed25519 keypair (Solana native curve)
- Generated locally using `@solana/web3.js` or `@solana/kit`
- Never transmitted anywhere

### Storage
- Encrypted with user-provided vault password
- Argon2id parameters: v0x13, 19 MiB memory, 2 iterations, 1 parallelism
- XChaCha20-Poly1305 AEAD with random 24-byte nonce
- Re-randomized on every save

### Backup/Restore
- Export: `solpay admin backup --output ~/backup.enc`
- Verify: `solpay admin backup verify ~/backup.enc`
- Restore: `solpay admin restore --from ~/backup.enc`

## Transaction Building

### SOL Transfer
```typescript
const transaction = new Transaction().add(
  SystemProgram.transfer({
    fromPubkey: wallet.publicKey,
    toPubkey: recipientPubkey,
    lamports: amount * LAMPORTS_PER_SOL,
  })
);
```

### SPL Token Transfer
```typescript
const transaction = new Transaction().add(
  createTransferInstruction(
    sourceATA,
    destinationATA,
    wallet.publicKey,
    amount * (10 ** decimals),
  )
);
```

### Associated Token Account
- Auto-create recipient ATA if it doesn't exist
- Include ATA creation instruction in transaction when needed
- Rent paid from sender's SOL balance

## OpenClaw Skill Pack

### SKILL.md

```markdown
---
name: solpay
description: Install and operate AgentPay Solana SDK. Trigger when an agent needs to set up a Solana wallet, check balances, transfer USD1 or SOL, configure spending policies, or handle manual approvals on Solana.
homepage: https://github.com/tonbistudio/agentpay-solana
metadata: {"openclaw":{"skillKey":"solpay","os":["darwin","linux","win32"],"requires":{"bins":["solpay"]}}}
---

# AgentPay Solana SDK

Use this skill as an operator playbook for Solana wallet operations.

## What This Skill Covers

- Install `solpay`
- Set up or reuse a Solana wallet
- Export and restore encrypted wallet backups
- Check SOL and SPL token balances
- Send SOL or SPL tokens (USD1, USDC, etc.)
- Configure spending policies
- Handle manual approval workflows

## Default Payment Assumption

- Default cluster: `mainnet`
- Default asset: `USD1`
- Default USD1 mint: `USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB`
- Gas asset: `SOL`

## Deterministic Flow

1. Check wallet exists: `solpay wallet --json`
2. If no wallet, tell user to run `solpay admin setup` locally
3. For transfers, check balance first: `solpay balance --json`
4. If SOL too low for fees, stop and show funding instructions
5. If token balance insufficient, stop and show funding instructions
6. Execute transfer with policy check
7. If manual approval triggered, show approval commands

## Current Command Shapes

- Wallet check: `solpay wallet --json`
- Setup: `solpay admin setup`
- Balance: `solpay balance --json`
- SOL transfer: `solpay transfer-native --to <PUBKEY> --amount <SOL>`
- Token transfer: `solpay transfer --token usd1 --to <PUBKEY> --amount <AMOUNT>`
- Policy TUI: `solpay admin tui`
- List approvals: `solpay admin list-approvals`
- Approve: `solpay admin approve --id <UUID>`

## Funding Rule

- For token transfers, check both token balance AND SOL for fees
- Solana fees are ~0.000005 SOL per signature, but keep 0.01 SOL buffer
- When funding needed, provide:
  - Wallet pubkey
  - Cluster (mainnet/devnet)
  - Assets needed
  - QR code if host supports images
```

## Tech Stack

### MVP (TypeScript only, no daemon)
- **Runtime:** Node.js 20+
- **Language:** TypeScript
- **Solana SDK:** `@solana/web3.js` or `@solana/kit`
- **SPL Token:** `@solana/spl-token`
- **CLI Framework:** `commander` or `yargs`
- **Encryption:** `libsodium-wrappers` (XChaCha20-Poly1305, Argon2id)
- **TUI:** `ink` (React for CLI) or `blessed`
- **Config:** JSON file in `~/.solpay/`

### Future (with daemon, matching EVM architecture)
- **Daemon:** Rust (same security model as EVM)
- **IPC:** Unix domain sockets
- **Keychain:** macOS System Keychain integration

## Implementation Phases

### Phase 1: MVP (Core Functionality)
- [ ] CLI scaffold (`solpay` command)
- [ ] Wallet generation (Ed25519)
- [ ] Encrypted vault storage
- [ ] Config management
- [ ] Balance checking (SOL + SPL)
- [ ] SOL transfers with policy check
- [ ] SPL token transfers with policy check
- [ ] Basic policy engine (per-tx, daily, weekly limits)
- [ ] USD1 pre-configured
- [ ] JSON output for all commands
- [ ] OpenClaw skill pack

### Phase 2: Full Policy System
- [ ] Manual approval workflow
- [ ] Destination overrides
- [ ] Daily transaction count limits
- [ ] TUI policy editor
- [ ] Approval queue management

### Phase 3: Production Hardening
- [ ] Daemon architecture (Rust)
- [ ] Unix socket IPC
- [ ] macOS Keychain integration
- [ ] Backup/restore with verification
- [ ] Multi-wallet support

### Phase 4: Ecosystem
- [ ] Additional SPL tokens
- [ ] DeFi integrations (Jupiter swaps?)
- [ ] Cross-chain (bridge to EVM USD1?)

## User Experience

### First Run
```
$ solpay admin setup

Welcome to AgentPay Solana SDK

Creating new wallet...
Enter vault password: ********
Confirm password: ********

✓ Wallet created
  Address: 7xK...abc
  Cluster: mainnet

Next steps:
1. Fund your wallet with SOL (for fees) and USD1
2. Configure spending policies: solpay admin tui
3. Start transferring: solpay transfer --help
```

### Basic Transfer
```
$ solpay transfer --token usd1 --to 9yZ...xyz --amount 10 --broadcast

Checking balance...
  USD1: 50.00
  SOL: 0.05 (fees OK)

Evaluating policy...
  ✓ Per-tx limit: 10 <= 100
  ✓ Daily limit: 10 <= 500 (used: 0)
  ✓ Weekly limit: 10 <= 2000 (used: 0)

Signing transaction...
Broadcasting...

✓ Transfer complete
  Signature: 5xK...
  Explorer: https://solscan.io/tx/5xK...
```

### Manual Approval Flow
```
$ solpay transfer --token usd1 --to 9yZ...xyz --amount 200 --broadcast

Checking balance...
  USD1: 500.00
  SOL: 0.05 (fees OK)

Evaluating policy...
  ⏸ Manual approval required (amount 200 in range 50-500)

Request ID: a1b2c3d4-...
Waiting for approval...

To approve: solpay admin approve --id a1b2c3d4-...
To reject: solpay admin reject --id a1b2c3d4-...
```

## File Structure

```
agentpay-solana/
├── package.json
├── tsconfig.json
├── README.md
├── SPEC.md (this file)
├── src/
│   ├── index.ts              # CLI entrypoint
│   ├── commands/
│   │   ├── admin/
│   │   │   ├── setup.ts
│   │   │   ├── tui.ts
│   │   │   ├── backup.ts
│   │   │   ├── restore.ts
│   │   │   ├── reset.ts
│   │   │   ├── approve.ts
│   │   │   └── reject.ts
│   │   ├── wallet.ts
│   │   ├── balance.ts
│   │   ├── transfer.ts
│   │   ├── transfer-native.ts
│   │   ├── config.ts
│   │   └── status.ts
│   ├── core/
│   │   ├── vault.ts          # Encrypted key storage
│   │   ├── policy.ts         # Policy engine
│   │   ├── config.ts         # Config management
│   │   ├── transaction.ts    # Tx building
│   │   └── rpc.ts            # Solana RPC client
│   └── utils/
│       ├── crypto.ts         # Encryption helpers
│       ├── format.ts         # Output formatting
│       └── qr.ts             # QR code generation
├── skills/
│   └── solpay/
│       ├── SKILL.md
│       └── references/
│           └── capabilities.md
└── test/
    └── ...
```

## Differences from AgentPay EVM

| Aspect | EVM | Solana |
|--------|-----|--------|
| Key curve | secp256k1 | Ed25519 |
| Address format | 0x... (40 hex) | Base58 (32-44 chars) |
| Native asset | ETH/BNB | SOL |
| Token standard | ERC-20 | SPL Token |
| Token accounts | Same as wallet | Associated Token Accounts |
| Approval concept | ERC-20 `approve()` | Delegate (less common) |
| Fee model | Gas price × gas used | Fixed ~5000 lamports/sig |
| Transaction format | RLP encoded | Borsh serialized |
| Nonce | Account nonce | Recent blockhash |

## Open Questions

1. **Daemon vs no daemon?** — MVP can skip the daemon (simpler), but loses some security properties. The EVM version uses a root LaunchDaemon for privilege separation.

2. **Keychain integration?** — macOS Keychain for vault password storage? Or keep it simple with password prompt?

3. **Priority fees?** — Solana priority fees are optional. Include in policy? Default to auto?

4. **ATA creation fees?** — Who pays for creating recipient's Associated Token Account? Always sender? Configurable?

5. **Versioned transactions?** — Use legacy or versioned transactions? Versioned needed for address lookup tables.

## Resources

- [AgentPay SDK (EVM)](https://github.com/worldliberty/agentpay-sdk)
- [AgentPay Docs](https://docs.worldlibertyfinancial.com/agentpay-sdk)
- [USD1 on Solana](https://solscan.io/token/USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB)
- [Solana Web3.js](https://solana-labs.github.io/solana-web3.js/)
- [SPL Token](https://spl.solana.com/token)

---

*This spec mirrors the AgentPay EVM SDK design while adapting for Solana's architecture.*
