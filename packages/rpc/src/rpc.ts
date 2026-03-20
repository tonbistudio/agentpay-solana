import {
	Connection,
	PublicKey,
	type RecentPrioritizationFees,
	type TransactionSignature,
	VersionedTransaction,
} from "@solana/web3.js";
import {
	getAssociatedTokenAddress,
	getAccount,
	type Account as TokenAccount,
} from "@solana/spl-token";

/**
 * Wrapper around @solana/web3.js Connection with convenience methods
 * for AgentPay operations.
 */
export class SolanaRpc {
	private connection: Connection;

	constructor(rpcUrl: string, commitment: "confirmed" | "finalized" = "confirmed") {
		this.connection = new Connection(rpcUrl, commitment);
	}

	/** Get the underlying Connection instance. */
	getConnection(): Connection {
		return this.connection;
	}

	/** Get SOL balance in lamports. */
	async getBalance(pubkey: string): Promise<number> {
		return this.connection.getBalance(new PublicKey(pubkey));
	}

	/** Get SPL token balance for a wallet (finds or creates ATA). */
	async getTokenBalance(
		walletPubkey: string,
		mintPubkey: string,
	): Promise<{ amount: string; decimals: number; uiAmount: number | null }> {
		const wallet = new PublicKey(walletPubkey);
		const mint = new PublicKey(mintPubkey);
		const ata = await getAssociatedTokenAddress(mint, wallet);

		try {
			const account: TokenAccount = await getAccount(this.connection, ata);
			const info = await this.connection.getTokenAccountBalance(ata);
			return {
				amount: info.value.amount,
				decimals: info.value.decimals,
				uiAmount: info.value.uiAmount,
			};
		} catch {
			// ATA doesn't exist — zero balance
			return { amount: "0", decimals: 0, uiAmount: 0 };
		}
	}

	/** Find the Associated Token Address for a wallet + mint. */
	async findAssociatedTokenAddress(walletPubkey: string, mintPubkey: string): Promise<string> {
		const wallet = new PublicKey(walletPubkey);
		const mint = new PublicKey(mintPubkey);
		const ata = await getAssociatedTokenAddress(mint, wallet);
		return ata.toBase58();
	}

	/** Check if an ATA exists. */
	async ataExists(walletPubkey: string, mintPubkey: string): Promise<boolean> {
		const wallet = new PublicKey(walletPubkey);
		const mint = new PublicKey(mintPubkey);
		const ata = await getAssociatedTokenAddress(mint, wallet);
		try {
			await getAccount(this.connection, ata);
			return true;
		} catch {
			return false;
		}
	}

	/** Get a recent blockhash. */
	async getRecentBlockhash(): Promise<{ blockhash: string; lastValidBlockHeight: number }> {
		return this.connection.getLatestBlockhash();
	}

	/** Get recent prioritization fees for auto-detection. */
	async getRecentPrioritizationFees(
		accounts?: string[],
	): Promise<RecentPrioritizationFees[]> {
		const pubkeys = accounts?.map((a) => new PublicKey(a));
		return this.connection.getRecentPrioritizationFees(
			pubkeys ? { lockedWritableAccounts: pubkeys } : undefined,
		);
	}

	/** Send a signed raw transaction. */
	async sendRawTransaction(
		rawTransaction: Buffer | Uint8Array,
	): Promise<TransactionSignature> {
		return this.connection.sendRawTransaction(rawTransaction, {
			skipPreflight: false,
			preflightCommitment: "confirmed",
		});
	}

	/** Confirm a transaction. */
	async confirmTransaction(
		signature: string,
		blockhash: string,
		lastValidBlockHeight: number,
	): Promise<void> {
		await this.connection.confirmTransaction(
			{
				signature,
				blockhash,
				lastValidBlockHeight,
			},
			"confirmed",
		);
	}

	/** Send and confirm a versioned transaction. */
	async sendAndConfirmTransaction(tx: VersionedTransaction): Promise<string> {
		// Extract the blockhash from the transaction's own message so we confirm
		// against the same blockhash that was used to build the transaction,
		// rather than fetching a new (possibly different) one.
		const blockhash = tx.message.recentBlockhash;
		const { lastValidBlockHeight } = await this.connection.getLatestBlockhash({
			commitment: "confirmed",
		});

		const rawTx = tx.serialize();
		const sig = await this.sendRawTransaction(rawTx);
		await this.confirmTransaction(sig, blockhash, lastValidBlockHeight);
		return sig;
	}
}
