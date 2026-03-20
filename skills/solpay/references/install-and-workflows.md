# Install And Workflows

## Install The Skill

From a repo checkout:

```bash
pnpm install
pnpm run build:ts
pnpm run build:rust
```

## Default Payment Assumption

If the user asks to send money and does not name a cluster or asset, use these defaults:

- cluster: `mainnet`
- asset: `USD1`
- token mint: `USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB`

This default removes two unnecessary clarification steps. The agent should still ask for the amount and recipient if those are missing.

## Wallet Reuse vs Setup

Start here:

```bash
solpay config show --json
```

Then try:

```bash
solpay wallet --json
```

Interpret the result like this:

- If `wallet --json` works, reuse the existing wallet.
- If it fails with `wallet metadata is unavailable`, the agent should treat that as "wallet setup is not in a reusable state yet" and move to setup.
- If `wallet --json` works but the user needs to re-run setup while preserving the same vault, use `solpay admin setup --reuse-existing`.

## First-Run Setup

Do not ask the user to paste `VAULT_PASSWORD` into chat.

Run:

```bash
solpay admin setup
```

The command:

- installs or refreshes the managed daemon
- creates the Ed25519 vault key and agent key
- imports the agent auth token into macOS Keychain
- prints the wallet Base58 public key
- prompts securely in the local terminal if it needs vault input

Capture these values immediately:

- wallet address (Base58 public key)
- vault key id
- agent key id
- daemon socket
- state file

Do not discard the wallet address. The skill should remember it and use it for future funding prompts.

After a fresh setup, create and verify an encrypted offline wallet backup immediately:

```bash
solpay admin backup --output ~/solpay-backups/solpay-wallet-backup.json
```

## Reuse Existing Wallet During Setup Recovery

Use this when the local vault still exists but the user needs to recover the managed daemon, fix root-owned setup state, or refresh local credentials without creating a new wallet.

```bash
solpay admin setup --reuse-existing
```

## Restore A Wallet From Backup

Use this when the original machine is gone, local wallet metadata was lost, or the user is intentionally rebuilding the same wallet on a new machine and has an encrypted backup file.

```bash
solpay admin setup --restore-wallet-from /path/to/solpay-wallet-backup.json
```

Important behavior:

- the CLI asks locally for the backup password
- the restored wallet keeps the same Base58 public key
- the managed daemon and local agent credentials are recreated on the new machine
- if the user does not have the backup file, this restore path is unavailable

## Funding A Wallet Before Sending Money

For outbound actions, always decide the cluster first.

Built-in practical examples in the current SDK:

- `mainnet` -> Solana Mainnet Beta, default RPC `https://api.mainnet-beta.solana.com`
- `devnet` -> Solana Devnet, default RPC `https://api.devnet.solana.com`
- `USD1` has built-in token mapping with mint `USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB` (6 decimals)
- `USDC` has built-in token mapping with mint `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` (6 decimals)
- `SOL` is the native asset (9 decimals, 1 SOL = 1,000,000,000 lamports)
- default settlement path for unspecified payments: `USD1` on `mainnet` (USDC is supported as an alternative)

SOL balance check:

```bash
solpay balance \
  --address <BASE58_ADDRESS> \
  --rpc-url <RPC_URL> \
  --json
```

SPL token balance check:

```bash
solpay balance \
  --address <BASE58_ADDRESS> \
  --token <MINT_ADDRESS> \
  --rpc-url <RPC_URL> \
  --json
```

If SOL balance is zero or obviously too low for the requested action, stop and ask the user to fund the wallet first.

For the default `USD1 on mainnet` flow:

- check `USD1` balance for the transfer value
- check `SOL` balance for gas (transaction fees)
- if both are missing, tell the user to send the requested amount of `USD1` to the wallet on Solana mainnet and add a small amount of `SOL` for transaction fees
- if only gas is missing, ask for `SOL` only
- if only token balance is missing, ask for `USD1` only

## Policy Setup

Do not ask the user to paste `VAULT_PASSWORD` into chat for policy work.

Default path:

```bash
solpay admin tui
```

Use the TUI when the user wants to:

- change default token limits
- add manual approval rules
- add destination-specific rules
- review or resolve approval requests

When guiding the user, keep it concrete:

- tell them to open `solpay admin tui`
- tell them which token to edit
- tell them the exact ceilings or approval thresholds to enter

## Policy CLI Reference

Only use the raw commands below if the user explicitly asks for exact CLI commands instead of the TUI.

### Token Default Limits

Use this when the user gives concrete spending ceilings.

Example for SOL:

```bash
solpay admin token set \
  --token sol \
  --per-tx 0.1 \
  --daily 1 \
  --weekly 7
```

Example for USDC:

```bash
solpay admin token set \
  --token usdc \
  --per-tx 10 \
  --daily 100 \
  --weekly 700
```

## Manual Approval Flow

If a payment hits a manual approval rule, do not describe it as a failed send.

Tell the user:

- the request was created and is waiting for approval
- they should use the local admin CLI approval commands
- for `transfer --broadcast`, `transfer-native --broadcast`, and `bitrefill buy --broadcast`, they should keep the original command running instead of rerunning it after approval
- if that original broadcast command is already gone after approval, they should use `solpay admin approve --id <UUID>`

If they explicitly want CLI commands, use:

```bash
solpay admin list-approvals
solpay admin approve --id <UUID>
solpay admin reject --id <UUID>
```

## Send Money

Native SOL transfer:

```bash
solpay transfer-native \
  --to <BASE58_RECIPIENT> \
  --amount 0.001 \
  --cluster mainnet \
  --json
```

SPL token transfer:

```bash
solpay transfer \
  --token usdc \
  --to <BASE58_RECIPIENT> \
  --amount 1 \
  --cluster mainnet \
  --json
```

If the user wants the signed transaction actually sent to the network in the same step, add `--broadcast`.

## Unsupported Features

Browser-based relay and web approval are unsupported in this release.
