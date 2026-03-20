/** A Solana cluster profile. */
export interface ClusterProfile {
	key: string;
	name: string;
	rpcUrl: string;
}

/** An SPL token profile with known metadata. */
export interface SplTokenProfile {
	key: string;
	name: string;
	mint: string;
	decimals: number;
}

export const BUILTIN_CLUSTERS: ClusterProfile[] = [
	{
		key: "mainnet",
		name: "Mainnet Beta",
		rpcUrl: "https://api.mainnet-beta.solana.com",
	},
	{
		key: "devnet",
		name: "Devnet",
		rpcUrl: "https://api.devnet.solana.com",
	},
];

export const BUILTIN_TOKENS: SplTokenProfile[] = [
	{
		key: "usd1",
		name: "USD1",
		mint: "USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB",
		decimals: 6,
	},
	{
		key: "usdc",
		name: "USDC",
		mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
		decimals: 6,
	},
	{
		key: "1",
		name: "1",
		mint: "GMvCfcZg8YvkkQmwDaAzCtHDrrEtgE74nQpQ7xNabonk",
		decimals: 6,
	},
	{
		key: "sol",
		name: "SOL",
		mint: "native",
		decimals: 9,
	},
];
