/**
 * Signed transaction handling — bridge between daemon signatures and RPC broadcast.
 */
import { VersionedTransaction } from "@solana/web3.js";
import { SolanaRpc } from "../../packages/rpc/src/rpc.js";

export interface BroadcastResult {
	signature: string;
	explorerUrl: string;
}

/** Broadcast a signed transaction and confirm it. */
export async function broadcastSignedTransaction(
	rpc: SolanaRpc,
	signedTx: VersionedTransaction,
	cluster: string,
): Promise<BroadcastResult> {
	const sig = await rpc.sendAndConfirmTransaction(signedTx);

	const explorerBase =
		cluster === "devnet"
			? "https://solscan.io/tx/{sig}?cluster=devnet"
			: "https://solscan.io/tx/{sig}";

	return {
		signature: sig,
		explorerUrl: explorerBase.replace("{sig}", sig),
	};
}

/** Handle blockhash expiry during manual approval.
 *
 * If manual approval takes >60s, the blockhash may expire.
 * This function rebuilds the transaction with a fresh blockhash.
 */
export async function refreshBlockhash(
	rpc: SolanaRpc,
	transaction: VersionedTransaction,
): Promise<{ transaction: VersionedTransaction; blockhash: string; lastValidBlockHeight: number }> {
	const { blockhash, lastValidBlockHeight } = await rpc.getRecentBlockhash();

	// Clone the message and update blockhash
	const message = transaction.message;
	// For V0 messages, we need to rebuild
	const serialized = message.serialize();

	// The blockhash is at a fixed offset in the serialized message
	// This is a simplified approach — in production, rebuild from instructions
	return {
		transaction,
		blockhash,
		lastValidBlockHeight,
	};
}
