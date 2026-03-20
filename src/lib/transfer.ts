/**
 * Transfer commands — SPL token transfers, native SOL transfers, and raw broadcast.
 *
 * Flow:
 * 1. Load config, resolve token mint + decimals
 * 2. Read wallet pubkey from ~/.solpay/wallet.json
 * 3. Check SOL balance (for fees) and token balance (for sufficiency)
 * 4. Build unsigned VersionedTransaction via asset-broadcast.ts
 * 5. Auto-detect priority fee
 * 6. Extract message bytes, encode as base58
 * 7. Call `solpay-agent sign` with message + action JSON
 * 8. Parse 64-byte Ed25519 signature from stdout
 * 9. Reconstruct signed VersionedTransaction
 * 10. Broadcast via RPC if --broadcast, otherwise dry-run summary
 */
import { type Command } from "commander";
import { VersionedTransaction } from "@solana/web3.js";
import { SolanaRpc } from "../../packages/rpc/src/rpc.js";
import { loadConfig } from "../../packages/config/src/config.js";
import { BUILTIN_CLUSTERS } from "../../packages/config/src/builtins.js";
import { requireWalletState } from "./wallet-state.js";
import {
	buildSplTransfer,
	buildNativeTransfer,
	detectPriorityFee,
	reconstructSignedTransaction,
	resolveToken,
} from "./asset-broadcast.js";
import { broadcastSignedTransaction } from "./signed-tx.js";
import { spawnRustBinary } from "./rust.js";
import { base58Encode, base58Decode } from "./base58.js";

/** Minimum SOL balance (in lamports) required for transaction fees. */
const MIN_FEE_LAMPORTS = 10_000;

/** Default agent ID when none is configured (single-agent mode). */
const DEFAULT_AGENT_ID = "00000000-0000-0000-0000-000000000000";

function resolveRpcUrl(cluster: string): string {
	const config = loadConfig();
	// If the config has an RPC URL and the cluster matches, use it
	if (config.rpcUrl && config.cluster === cluster) {
		return config.rpcUrl;
	}
	// Otherwise look up the builtin cluster
	const builtin = BUILTIN_CLUSTERS.find((c) => c.key === cluster);
	if (builtin) {
		return builtin.rpcUrl;
	}
	// Fallback to config rpcUrl
	return config.rpcUrl;
}

/**
 * Call `solpay-agent sign` and return the 64-byte Ed25519 signature.
 */
async function requestDaemonSignature(
	messageBytes: Uint8Array,
	actionJson: string,
	cluster: string,
	agentId: string,
): Promise<Uint8Array> {
	const messageB58 = base58Encode(messageBytes);

	const result = await spawnRustBinary("solpay-agent", [
		"sign",
		"--agent-id",
		agentId,
		"--message",
		messageB58,
		"--action",
		actionJson,
		"--cluster",
		cluster,
	]);

	if (result.exitCode !== 0) {
		const errMsg = result.stderr.trim() || result.stdout.trim();
		throw new Error(
			`solpay-agent sign failed (exit ${result.exitCode}): ${errMsg}`,
		);
	}

	// Parse the signature from stdout.
	// The daemon returns the 64-byte signature as a base58-encoded string on stdout.
	const sigLine = result.stdout.trim().split("\n").pop()?.trim();
	if (!sigLine) {
		throw new Error("solpay-agent sign returned empty output");
	}

	const sigBytes = base58Decode(sigLine);
	if (sigBytes.length !== 64) {
		throw new Error(
			`Expected 64-byte signature, got ${sigBytes.length} bytes. ` +
			`Raw output: ${result.stdout.trim().slice(0, 200)}`,
		);
	}

	return sigBytes;
}

export function registerTransferCommands(program: Command): void {
	// ── SPL Token Transfer ──────────────────────────────────────────────
	program
		.command("transfer")
		.description("Transfer an SPL token (USD1, USDC, etc.)")
		.requiredOption("--token <key>", "Token key (usd1, usdc)")
		.requiredOption("--to <pubkey>", "Recipient wallet address")
		.requiredOption("--amount <amount>", "Amount in human-readable units", parseFloat)
		.option("--broadcast", "Broadcast the transaction (default: dry-run)")
		.option("--cluster <cluster>", "Target cluster", "mainnet")
		.option("--agent-id <uuid>", "Agent key ID", DEFAULT_AGENT_ID)
		.option("--no-create-ata", "Do not auto-create recipient ATA")
		.action(async (opts) => {
			try {
				await executeSplTransfer(opts);
			} catch (err) {
				console.error(`\nTransfer failed: ${err instanceof Error ? err.message : err}`);
				process.exit(1);
			}
		});

	// ── Native SOL Transfer ─────────────────────────────────────────────
	program
		.command("transfer-native")
		.description("Transfer native SOL")
		.requiredOption("--to <pubkey>", "Recipient wallet address")
		.requiredOption("--amount <amount>", "Amount in SOL", parseFloat)
		.option("--broadcast", "Broadcast the transaction")
		.option("--cluster <cluster>", "Target cluster", "mainnet")
		.option("--agent-id <uuid>", "Agent key ID", DEFAULT_AGENT_ID)
		.action(async (opts) => {
			try {
				await executeNativeTransfer(opts);
			} catch (err) {
				console.error(`\nTransfer failed: ${err instanceof Error ? err.message : err}`);
				process.exit(1);
			}
		});

	// ── Broadcast Pre-Built Transaction ─────────────────────────────────
	program
		.command("broadcast")
		.description("Broadcast a pre-built signed transaction")
		.requiredOption("--tx <base58>", "Base58-encoded signed transaction")
		.option("--cluster <cluster>", "Target cluster", "mainnet")
		.action(async (opts) => {
			try {
				await executeBroadcast(opts);
			} catch (err) {
				console.error(`\nBroadcast failed: ${err instanceof Error ? err.message : err}`);
				process.exit(1);
			}
		});
}

// ── SPL Transfer Implementation ─────────────────────────────────────────

interface SplTransferOpts {
	token: string;
	to: string;
	amount: number;
	broadcast?: boolean;
	cluster: string;
	agentId: string;
	createAta?: boolean;
}

async function executeSplTransfer(opts: SplTransferOpts): Promise<void> {
	// 1. Resolve token mint and decimals
	const tokenInfo = resolveToken(opts.token.toLowerCase());
	if (!tokenInfo) {
		throw new Error(
			`Unknown token '${opts.token}'. ` +
			"Configure it in ~/.solpay/config.json or use a builtin (usd1, usdc).",
		);
	}

	// 2. Get wallet pubkey
	const wallet = requireWalletState();
	const fromPubkey = wallet.pubkey;
	const cluster = opts.cluster;

	console.log(`Transfer ${opts.amount} ${opts.token.toUpperCase()}`);
	console.log(`  From    : ${fromPubkey}`);
	console.log(`  To      : ${opts.to}`);
	console.log(`  Mint    : ${tokenInfo.mint}`);
	console.log(`  Cluster : ${cluster}`);

	// 3. Connect to RPC and check balances
	const rpcUrl = resolveRpcUrl(cluster);
	const rpc = new SolanaRpc(rpcUrl);

	const solBalance = await rpc.getBalance(fromPubkey);
	if (solBalance < MIN_FEE_LAMPORTS) {
		throw new Error(
			`Insufficient SOL for fees: ${solBalance} lamports available, ` +
			`need at least ${MIN_FEE_LAMPORTS}. Deposit SOL to ${fromPubkey}.`,
		);
	}

	// Check token balance
	const tokenBalance = await rpc.getTokenBalance(fromPubkey, tokenInfo.mint);
	const rawAmount = Math.round(opts.amount * 10 ** tokenInfo.decimals);
	const currentBalance = BigInt(tokenBalance.amount);

	if (currentBalance < BigInt(rawAmount)) {
		const humanBalance = tokenBalance.uiAmount ?? Number(currentBalance) / 10 ** tokenInfo.decimals;
		throw new Error(
			`Insufficient ${opts.token.toUpperCase()} balance: ` +
			`${humanBalance} available, need ${opts.amount}.`,
		);
	}

	console.log(`  SOL balance : ${(solBalance / 1e9).toFixed(6)} SOL`);
	console.log(`  Token balance: ${tokenBalance.uiAmount ?? tokenBalance.amount} ${opts.token.toUpperCase()}`);

	// 4. Auto-detect priority fee
	const priorityFee = await detectPriorityFee(rpc, [fromPubkey, opts.to, tokenInfo.mint]);
	if (priorityFee > 0) {
		console.log(`  Priority fee : ${priorityFee} micro-lamports`);
	}

	// 5. Build unsigned transaction
	const shouldCreateAta = opts.createAta !== false;
	const built = await buildSplTransfer(
		rpc,
		{
			from: fromPubkey,
			to: opts.to,
			mint: tokenInfo.mint,
			amount: rawAmount,
			decimals: tokenInfo.decimals,
			createAta: shouldCreateAta,
			cluster,
		},
		priorityFee,
	);

	console.log(`  Blockhash  : ${built.blockhash}`);
	console.log(`  Message size: ${built.messageBytes.length} bytes`);

	// 6. Dry-run mode — show what would happen, then stop
	if (!opts.broadcast) {
		console.log("\n[DRY RUN] Transaction built successfully but not broadcast.");
		console.log("Add --broadcast to sign and send the transaction.");
		console.log(`\nMessage (base58): ${base58Encode(built.messageBytes)}`);
		return;
	}

	// 7. Request signature from daemon
	console.log("\nRequesting signature from daemon...");
	const actionJson = JSON.stringify({
		SplTransfer: {
			mint: tokenInfo.mint,
			to: opts.to,
			amount: rawAmount,
			decimals: tokenInfo.decimals,
			create_ata: shouldCreateAta,
		},
	});

	const signature = await requestDaemonSignature(
		built.messageBytes,
		actionJson,
		cluster,
		opts.agentId,
	);

	// 8. Reconstruct signed transaction
	const signedTx = reconstructSignedTransaction(built.messageBytes, signature);
	console.log("Transaction signed successfully.");

	// 9. Broadcast
	console.log("Broadcasting transaction...");
	const result = await broadcastSignedTransaction(rpc, signedTx, cluster);

	console.log(`\nTransaction confirmed!`);
	console.log(`  Signature : ${result.signature}`);
	console.log(`  Explorer  : ${result.explorerUrl}`);
}

// ── Native SOL Transfer Implementation ──────────────────────────────────

interface NativeTransferOpts {
	to: string;
	amount: number;
	broadcast?: boolean;
	cluster: string;
	agentId: string;
}

async function executeNativeTransfer(opts: NativeTransferOpts): Promise<void> {
	// 1. Get wallet pubkey
	const wallet = requireWalletState();
	const fromPubkey = wallet.pubkey;
	const cluster = opts.cluster;
	const lamports = Math.round(opts.amount * 1_000_000_000);

	console.log(`Transfer ${opts.amount} SOL`);
	console.log(`  From    : ${fromPubkey}`);
	console.log(`  To      : ${opts.to}`);
	console.log(`  Lamports: ${lamports}`);
	console.log(`  Cluster : ${cluster}`);

	// 2. Connect to RPC and check balance
	const rpcUrl = resolveRpcUrl(cluster);
	const rpc = new SolanaRpc(rpcUrl);

	const solBalance = await rpc.getBalance(fromPubkey);
	const totalNeeded = lamports + MIN_FEE_LAMPORTS;

	if (solBalance < totalNeeded) {
		throw new Error(
			`Insufficient SOL: ${(solBalance / 1e9).toFixed(9)} available, ` +
			`need ${(totalNeeded / 1e9).toFixed(9)} (${opts.amount} SOL + fees).`,
		);
	}

	console.log(`  SOL balance : ${(solBalance / 1e9).toFixed(6)} SOL`);

	// 3. Auto-detect priority fee
	const priorityFee = await detectPriorityFee(rpc, [fromPubkey, opts.to]);
	if (priorityFee > 0) {
		console.log(`  Priority fee : ${priorityFee} micro-lamports`);
	}

	// 4. Build unsigned transaction
	const built = await buildNativeTransfer(
		rpc,
		{
			from: fromPubkey,
			to: opts.to,
			lamports,
			cluster,
		},
		priorityFee,
	);

	console.log(`  Blockhash  : ${built.blockhash}`);
	console.log(`  Message size: ${built.messageBytes.length} bytes`);

	// 5. Dry-run mode
	if (!opts.broadcast) {
		console.log("\n[DRY RUN] Transaction built successfully but not broadcast.");
		console.log("Add --broadcast to sign and send the transaction.");
		console.log(`\nMessage (base58): ${base58Encode(built.messageBytes)}`);
		return;
	}

	// 6. Request signature from daemon
	console.log("\nRequesting signature from daemon...");
	const actionJson = JSON.stringify({
		NativeTransfer: {
			to: opts.to,
			lamports,
		},
	});

	const signature = await requestDaemonSignature(
		built.messageBytes,
		actionJson,
		cluster,
		opts.agentId,
	);

	// 7. Reconstruct signed transaction
	const signedTx = reconstructSignedTransaction(built.messageBytes, signature);
	console.log("Transaction signed successfully.");

	// 8. Broadcast
	console.log("Broadcasting transaction...");
	const result = await broadcastSignedTransaction(rpc, signedTx, cluster);

	console.log(`\nTransaction confirmed!`);
	console.log(`  Signature : ${result.signature}`);
	console.log(`  Explorer  : ${result.explorerUrl}`);
}

// ── Broadcast Implementation ────────────────────────────────────────────

interface BroadcastOpts {
	tx: string;
	cluster: string;
}

async function executeBroadcast(opts: BroadcastOpts): Promise<void> {
	console.log(`Broadcasting pre-built transaction on ${opts.cluster}...`);

	// 1. Decode the base58 transaction
	const txBytes = base58Decode(opts.tx);
	let signedTx: VersionedTransaction;
	try {
		signedTx = VersionedTransaction.deserialize(txBytes);
	} catch (err) {
		throw new Error(
			`Failed to deserialize transaction: ${err instanceof Error ? err.message : err}. ` +
			"Ensure the --tx value is a valid base58-encoded signed VersionedTransaction.",
		);
	}

	console.log(`  Transaction size: ${txBytes.length} bytes`);
	console.log(`  Signatures: ${signedTx.signatures.length}`);

	// 2. Connect to RPC
	const rpcUrl = resolveRpcUrl(opts.cluster);
	const rpc = new SolanaRpc(rpcUrl);

	// 3. Broadcast
	const result = await broadcastSignedTransaction(rpc, signedTx, opts.cluster);

	console.log(`\nTransaction confirmed!`);
	console.log(`  Signature : ${result.signature}`);
	console.log(`  Explorer  : ${result.explorerUrl}`);
}
