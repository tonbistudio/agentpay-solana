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
- Balance: `solpay balance --json --pubkey <ADDRESS>`
- SOL transfer: `solpay transfer-native --to <PUBKEY> --amount <SOL> --broadcast`
- Token transfer: `solpay transfer --token usd1 --to <PUBKEY> --amount <AMOUNT> --broadcast`
- Policy TUI: `solpay admin tui`
- Set policies: `solpay admin token set --token usd1 --per-tx 10 --daily 100 --weekly 700`
- List approvals: `solpay admin list-approvals`
- Approve: `solpay admin approve --id <UUID>`
- Config: `solpay config show`
- Status: `solpay status --json`

## Funding Rule

- For token transfers, check both token balance AND SOL for fees
- Solana fees are ~0.000005 SOL per signature, but keep 0.01 SOL buffer
- When funding needed, provide:
  - Wallet pubkey
  - Cluster (mainnet/devnet)
  - Assets needed
