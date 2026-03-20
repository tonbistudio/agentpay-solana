/**
 * Signed transaction handling — bridge between daemon signatures and RPC broadcast.
 */
import { VersionedTransaction } from "@solana/web3.js";
import { SolanaRpc } from "../../packages/rpc/src/rpc.js";

export interface BroadcastResult {
	signature: string;
	explorerUrl: string;
}

/**
 * Broadcast a signed transaction and confirm it.
 *
 * Note: If the transaction's blockhash has expired (e.g. due to slow manual
 * approval), the caller should rebuild the transaction from scratch with fresh
 * params (blockhash, instructions, priority fee) and re-sign via the daemon.
 * V0 VersionedTransactions cannot have their blockhash swapped in-place without
 * access to the original instructions.
 */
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
