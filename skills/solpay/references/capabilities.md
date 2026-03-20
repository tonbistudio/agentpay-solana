# AgentPay Solana SDK Capabilities

## Supported Operations

| Operation | Command | Status |
|-----------|---------|--------|
| Wallet setup | `solpay admin setup` | Implemented |
| Wallet info | `solpay wallet --json` | Implemented |
| SOL balance | `solpay balance --pubkey <addr>` | Implemented |
| Token balance | `solpay balance --token usd1 --pubkey <addr>` | Implemented |
| SOL transfer | `solpay transfer-native --to <addr> --amount <sol>` | Scaffold |
| SPL transfer | `solpay transfer --token usd1 --to <addr> --amount <amt>` | Scaffold |
| Policy management | `solpay admin token set --token ...` | Implemented |
| Manual approval | `solpay admin approve --id <uuid>` | Implemented |
| Bitrefill | `solpay bitrefill search --query <text>` | Scaffold |

## Supported Tokens

| Token | Mint | Decimals |
|-------|------|----------|
| USD1 | `USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB` | 6 |
| USDC | `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` | 6 |
| SOL | (native) | 9 |

## Supported Clusters

| Cluster | RPC URL |
|---------|---------|
| mainnet | `https://api.mainnet-beta.solana.com` |
| devnet | `https://api.devnet.solana.com` |
