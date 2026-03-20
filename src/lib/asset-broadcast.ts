/**
 * Transaction builder for Solana: SOL transfers, SPL transfers, ATA creation,
 * blockhash fetch, priority fee auto-detect, VersionedTransaction V0 construction.
 *
 * Critical flow:
 * 1. TS builds unsigned VersionedTransaction
 * 2. Extracts message bytes
 * 3. Sends to daemon via `solpay-agent sign`
 * 4. Daemon evaluates policy, signs with Ed25519, returns 64-byte signature
 * 5. TS reconstructs signed transaction, broadcasts via RPC
 */
import {
	Connection,
	PublicKey,
	SystemProgram,
	TransactionMessage,
	VersionedTransaction,
	type TransactionInstruction,
	ComputeBudgetProgram,
} from "@solana/web3.js";
import {
	createTransferInstruction,
	getAssociatedTokenAddress,
	createAssociatedTokenAccountInstruction,
	getAccount,
} from "@solana/spl-token";
import { SolanaRpc } from "../../packages/rpc/src/rpc.js";
import { loadConfig } from "../../packages/config/src/config.js";
import { BUILTIN_TOKENS } from "../../packages/config/src/builtins.js";

export interface TransferParams {
	from: string;
	to: string;
	cluster: string;
}

export interface NativeTransferParams extends TransferParams {
	lamports: number;
}

export interface SplTransferParams extends TransferParams {
	mint: string;
	amount: number;
	decimals: number;
	createAta: boolean;
}

export interface BuiltTransaction {
	transaction: VersionedTransaction;
	messageBytes: Uint8Array;
	blockhash: string;
	lastValidBlockHeight: number;
}

/** Build an unsigned SOL transfer transaction. */
export async function buildNativeTransfer(
	rpc: SolanaRpc,
	params: NativeTransferParams,
	priorityFeeMicroLamports?: number,
): Promise<BuiltTransaction> {
	const fromPubkey = new PublicKey(params.from);
	const toPubkey = new PublicKey(params.to);

	const instructions: TransactionInstruction[] = [];

	// Optional priority fee (micro-lamports per compute unit)
	if (priorityFeeMicroLamports && priorityFeeMicroLamports > 0) {
		instructions.push(
			ComputeBudgetProgram.setComputeUnitPrice({
				microLamports: priorityFeeMicroLamports,
			}),
		);
	}

	instructions.push(
		SystemProgram.transfer({
			fromPubkey,
			toPubkey,
			lamports: params.lamports,
		}),
	);

	return buildVersionedTransaction(rpc, fromPubkey, instructions);
}

/** Build an unsigned SPL token transfer transaction. */
export async function buildSplTransfer(
	rpc: SolanaRpc,
	params: SplTransferParams,
	priorityFeeMicroLamports?: number,
): Promise<BuiltTransaction> {
	const fromPubkey = new PublicKey(params.from);
	const toPubkey = new PublicKey(params.to);
	const mintPubkey = new PublicKey(params.mint);

	const sourceAta = await getAssociatedTokenAddress(mintPubkey, fromPubkey);
	const destAta = await getAssociatedTokenAddress(mintPubkey, toPubkey);

	const instructions: TransactionInstruction[] = [];

	// Optional priority fee (micro-lamports per compute unit)
	if (priorityFeeMicroLamports && priorityFeeMicroLamports > 0) {
		instructions.push(
			ComputeBudgetProgram.setComputeUnitPrice({
				microLamports: priorityFeeMicroLamports,
			}),
		);
	}

	// Auto-create recipient ATA if needed
	if (params.createAta) {
		const connection = rpc.getConnection();
		try {
			await getAccount(connection, destAta);
		} catch {
			// ATA doesn't exist — create it (sender pays rent)
			instructions.push(
				createAssociatedTokenAccountInstruction(
					fromPubkey,  // payer
					destAta,     // ata
					toPubkey,    // owner
					mintPubkey,  // mint
				),
			);
		}
	}

	// SPL transfer instruction
	instructions.push(
		createTransferInstruction(
			sourceAta,
			destAta,
			fromPubkey,
			params.amount,
		),
	);

	return buildVersionedTransaction(rpc, fromPubkey, instructions);
}

/** Build a VersionedTransaction V0 from instructions. */
async function buildVersionedTransaction(
	rpc: SolanaRpc,
	feePayer: PublicKey,
	instructions: TransactionInstruction[],
): Promise<BuiltTransaction> {
	const { blockhash, lastValidBlockHeight } = await rpc.getRecentBlockhash();

	const messageV0 = new TransactionMessage({
		payerKey: feePayer,
		recentBlockhash: blockhash,
		instructions,
	}).compileToV0Message();

	const transaction = new VersionedTransaction(messageV0);
	const messageBytes = transaction.message.serialize();

	return {
		transaction,
		messageBytes,
		blockhash,
		lastValidBlockHeight,
	};
}

/** Auto-detect priority fee from recent transactions.
 *  Returns the median recent prioritization fee in micro-lamports per compute unit,
 *  capped at `capMicroLamports`.
 */
export async function detectPriorityFee(
	rpc: SolanaRpc,
	accounts: string[],
	capMicroLamports: number = 100_000,
): Promise<number> {
	try {
		const fees = await rpc.getRecentPrioritizationFees(accounts);
		if (fees.length === 0) return 0;

		// Use median of recent fees (already in micro-lamports per compute unit)
		const sorted = fees
			.map((f) => f.prioritizationFee)
			.sort((a, b) => a - b);
		const median = sorted[Math.floor(sorted.length / 2)];

		return Math.min(median, capMicroLamports);
	} catch {
		return 0;
	}
}

/** Reconstruct a signed transaction from message + signature. */
export function reconstructSignedTransaction(
	messageBytes: Uint8Array,
	signature: Uint8Array,
): VersionedTransaction {
	// Reconstruct the message
	const transaction = VersionedTransaction.deserialize(
		// Build the full serialized transaction: signatures + message
		buildSerializedTransaction(signature, messageBytes),
	);
	return transaction;
}

/** Build serialized transaction bytes: compact array of signatures + message. */
function buildSerializedTransaction(
	signature: Uint8Array,
	messageBytes: Uint8Array,
): Uint8Array {
	// VersionedTransaction format:
	// - compact-u16 number of signatures
	// - signature bytes (64 each)
	// - message bytes
	const numSigs = 1;
	const buf = new Uint8Array(1 + 64 + messageBytes.length);
	buf[0] = numSigs; // compact-u16 for 1 = single byte 0x01
	buf.set(signature, 1);
	buf.set(messageBytes, 1 + 64);
	return buf;
}

/** Resolve a token key to mint address and decimals. */
export function resolveToken(tokenKey: string): { mint: string; decimals: number } | null {
	const config = loadConfig();
	const tokenConfig = config.tokens[tokenKey];
	if (tokenConfig) {
		return { mint: tokenConfig.mint, decimals: tokenConfig.decimals };
	}

	const builtin = BUILTIN_TOKENS.find((t) => t.key === tokenKey);
	if (builtin && builtin.mint !== "native") {
		return { mint: builtin.mint, decimals: builtin.decimals };
	}

	return null;
}
