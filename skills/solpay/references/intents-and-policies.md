# Intents And Policies

## Deterministic Intent Handling

- `install`: install `solpay`
- `setup-wallet`: run `solpay admin setup`
- `reuse-wallet-setup`: run `solpay admin setup --reuse-existing`
- `backup-wallet`: run `solpay admin backup --output <PATH>`
- `restore-wallet`: run `solpay admin setup --restore-wallet-from <PATH>`
- `fund-wallet`: provide Base58 address, cluster, asset, and QR
- `send-native`: use `solpay transfer-native`
- `send-token`: use `solpay transfer`
- `set-policy`: guide the user through `solpay admin tui`
- `manual-approval`: tell the user the request is waiting for approval, then guide them to the exact local admin CLI approval commands

## Minimal Clarification

- If cluster is missing, use `mainnet`.
- If asset is missing for a payment, use `USD1` on `mainnet` (USDC is supported as an alternative).
- Only ask for the remaining critical fields:
  - amount
  - recipient (Base58 public key)

## Wallet Logic

- If `solpay wallet --json` works, reuse that wallet.
- If it fails with wallet metadata unavailable, run `solpay admin setup` when the user is trying to transact now.
- If the wallet exists but the user needs to re-run setup without changing vaults, run `solpay admin setup --reuse-existing`.
- If the wallet or machine is gone but the user has an encrypted backup file, run `solpay admin setup --restore-wallet-from <PATH>`.
- Save the printed wallet Base58 address immediately after setup.

## Funding Logic

- Native transfer: check SOL balance first.
- SPL token transfer: check token balance and SOL gas balance.
- For the default `USD1 on mainnet`, explain that `USD1` is the payment asset and `SOL` is the gas asset.
- If funding is missing, stop and ask the user to top up before sending.

## Policy Logic

- Never ask the user to paste `VAULT_PASSWORD` into chat.
- Default to `solpay admin tui` for policy changes.
- If the user gives concrete limits, tell them exactly which token and ceilings to enter in the TUI.
- If the user says "pause bigger payments", tell them to add a manual approval threshold in the TUI for that amount range.
- If the user wants destination-specific overrides, use `solpay admin tui` or say plainly that the current non-interactive path does not apply them.
- If a payment is waiting for manual approval, describe it as pending approval and explain how the user can approve or reject it.
- Prefer the local admin CLI approval commands for manual approvals.
- For `transfer --broadcast`, `transfer-native --broadcast`, and `bitrefill buy --broadcast`, tell the user to keep the original command running after approving locally.
- If that original broadcast command is already gone after approval, tell the user to use `solpay admin approve --id <UUID>`.
