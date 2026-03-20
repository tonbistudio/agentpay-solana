/**
 * RPC validation — verifies the configured RPC endpoint is reachable
 * and returns the expected Solana cluster (genesis hash check).
 *
 * On Solana, cluster identity is determined by the genesis hash, not a
 * chain ID like EVM. Known genesis hashes:
 * - Mainnet: 5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d
 * - Devnet:  EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG
 */

/** Known genesis hashes for Solana clusters. */
const CLUSTER_GENESIS_HASHES: Record<string, string> = {
  mainnet: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d",
  devnet: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
};

export function assertRpcClusterMatches(
  expectedCluster: string,
  actualGenesisHash: string,
): void {
  const expectedGenesisHash = CLUSTER_GENESIS_HASHES[expectedCluster];
  if (!expectedGenesisHash) {
    // Unknown cluster — skip genesis hash validation (custom/localnet).
    return;
  }

  if (actualGenesisHash !== expectedGenesisHash) {
    throw new Error(
      `RPC endpoint genesis hash ${actualGenesisHash} does not match expected cluster '${expectedCluster}' (expected ${expectedGenesisHash})`,
    );
  }
}

export { CLUSTER_GENESIS_HASHES };
