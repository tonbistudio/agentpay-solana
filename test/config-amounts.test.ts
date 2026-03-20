import { describe, it } from "node:test";
import * as assert from "node:assert/strict";
import {
	parseConfiguredAmount,
	formatConfiguredAmount,
	normalizePositiveDecimalInput,
	resolveSplTokenAsset,
	resolveNativeSolAsset,
	normalizeAgentAmountOutput,
	rewriteAmountPolicyErrorMessage,
} from "../src/lib/config-amounts.js";
import { defaultConfig } from "../packages/config/src/config.js";

describe("config amounts", () => {
	it("parseConfiguredAmount converts decimal SOL to lamports", () => {
		// SOL: 9 decimals
		assert.equal(parseConfiguredAmount("1", 9), 1_000_000_000n);
		assert.equal(parseConfiguredAmount("0.5", 9), 500_000_000n);
		assert.equal(parseConfiguredAmount("10.123456789", 9), 10_123_456_789n);
	});

	it("parseConfiguredAmount converts decimal USDC to base units", () => {
		// USDC: 6 decimals
		assert.equal(parseConfiguredAmount("1", 6), 1_000_000n);
		assert.equal(parseConfiguredAmount("10.5", 6), 10_500_000n);
		assert.equal(parseConfiguredAmount("0.000001", 6), 1n);
	});

	it("formatConfiguredAmount converts lamports back to decimal SOL", () => {
		assert.equal(formatConfiguredAmount(1_000_000_000n, 9), "1");
		assert.equal(formatConfiguredAmount(500_000_000n, 9), "0.5");
		assert.equal(formatConfiguredAmount(10_123_456_789n, 9), "10.123456789");
	});

	it("formatConfiguredAmount converts base units back to decimal USDC", () => {
		assert.equal(formatConfiguredAmount(1_000_000n, 6), "1");
		assert.equal(formatConfiguredAmount(10_500_000n, 6), "10.5");
		assert.equal(formatConfiguredAmount("1500", 3), "1.5");
	});

	it("formatConfiguredAmount accepts string inputs", () => {
		assert.equal(formatConfiguredAmount("1000000000", 9), "1");
		assert.equal(formatConfiguredAmount("10500000", 6), "10.5");
	});

	it("formatConfiguredAmount accepts bigint inputs", () => {
		assert.equal(formatConfiguredAmount(1500n, 3), "1.5");
	});

	it("parseConfiguredAmount handles very large values as bigint", () => {
		// JS BigInt can handle values larger than u128; the parser returns bigint
		const result = parseConfiguredAmount("10000000000000000000000", 6);
		assert.equal(typeof result, "bigint");
		assert.ok(result > 0n);
	});

	it("parseConfiguredAmount rejects zero values", () => {
		assert.throws(
			() => parseConfiguredAmount("0", 9),
			/amount must be greater than zero/,
		);
	});

	it("parseConfiguredAmount rejects empty values", () => {
		assert.throws(
			() => parseConfiguredAmount("   ", 9),
			/amount is required/,
		);
	});

	it("parseConfiguredAmount rejects too many fractional digits", () => {
		assert.throws(
			() => parseConfiguredAmount("1.2.3", 2),
			/at most 2 fractional digits/,
		);
	});

	it("parseConfiguredAmount rejects excess fractional digits", () => {
		assert.throws(
			() => parseConfiguredAmount("0.0000000000000000011", 9),
			/at most 9 fractional digits/,
		);
	});

	it("normalizePositiveDecimalInput validates decimal strings", () => {
		assert.equal(normalizePositiveDecimalInput("10.25", "amount"), "10.25");
		assert.equal(normalizePositiveDecimalInput("1", "amount"), "1");
	});

	it("normalizePositiveDecimalInput rejects zero values", () => {
		assert.throws(
			() => normalizePositiveDecimalInput("0.000", "amount"),
			/amount must be greater than zero/,
		);
	});

	it("normalizePositiveDecimalInput rejects scientific notation", () => {
		assert.throws(
			() => normalizePositiveDecimalInput("1e3", "amount"),
			/amount must be a positive decimal string/,
		);
	});

	it("normalizePositiveDecimalInput rejects empty strings", () => {
		assert.throws(
			() => normalizePositiveDecimalInput("   ", "amount"),
			/amount is required/,
		);
	});

	it("resolveNativeSolAsset returns SOL with 9 decimals", () => {
		const asset = resolveNativeSolAsset();
		assert.equal(asset.symbol, "SOL");
		assert.equal(asset.decimals, 9);
		assert.equal(asset.assetId, "native_sol");
	});

	it("resolveSplTokenAsset resolves USD1 from config", () => {
		const config = defaultConfig();
		const asset = resolveSplTokenAsset(
			config,
			"USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB",
		);
		assert.equal(asset.symbol, "USD1");
		assert.equal(asset.decimals, 6);
	});

	it("resolveSplTokenAsset resolves USDC from config", () => {
		const config = defaultConfig();
		const asset = resolveSplTokenAsset(
			config,
			"EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
		);
		assert.equal(asset.symbol, "USDC");
		assert.equal(asset.decimals, 6);
	});

	it("resolveSplTokenAsset rejects unconfigured tokens", () => {
		const config = defaultConfig();
		assert.throws(
			() => resolveSplTokenAsset(config, "UnknownMintAddress1234567890"),
			/is not configured/,
		);
	});

	it("normalizeAgentAmountOutput removes raw lamport amount", () => {
		const config = defaultConfig();
		const asset = resolveSplTokenAsset(
			config,
			"USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB",
		);
		const normalized = normalizeAgentAmountOutput(
			{
				command: "transfer",
				cluster: "mainnet",
				asset: "spl:USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB",
				counterparty: "7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV",
				amount_lamports: "10000000",
			},
			asset,
		);
		assert.equal(normalized.asset, "USD1");
		assert.equal(normalized.amount, "10");
		assert.equal(
			normalized.assetId,
			"spl:USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB",
		);
	});

	it("rewriteAmountPolicyErrorMessage rewrites per-transaction policy amounts", () => {
		const config = defaultConfig();
		const asset = resolveSplTokenAsset(
			config,
			"USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB",
		);
		const rewritten = rewriteAmountPolicyErrorMessage(
			"policy check failed: per transaction max 1000000 < requested 10000000",
			asset,
		);
		assert.equal(
			rewritten,
			"policy check failed: per transaction max 1 USD1 < requested 10 USD1",
		);
	});

	it("rewriteAmountPolicyErrorMessage rewrites window policy amounts", () => {
		const config = defaultConfig();
		const asset = resolveSplTokenAsset(
			config,
			"USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB",
		);
		const rewritten = rewriteAmountPolicyErrorMessage(
			"policy check failed: window usage 1000000 + requested 2000000 > max 3000000",
			asset,
		);
		assert.equal(
			rewritten,
			"policy check failed: window usage 1 USD1 + requested 2 USD1 > max 3 USD1",
		);
	});

	it("rewriteAmountPolicyErrorMessage rewrites manual-approval range with None", () => {
		const config = defaultConfig();
		const asset = resolveSplTokenAsset(
			config,
			"USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB",
		);
		const rewritten = rewriteAmountPolicyErrorMessage(
			"requires manual approval for requested amount 2000000 within range None..=5000000",
			asset,
		);
		assert.equal(
			rewritten,
			"requires manual approval for requested amount 2 USD1 within range None..=5 USD1",
		);
	});

	it("rewriteAmountPolicyErrorMessage rewrites manual-approval range with Some", () => {
		const config = defaultConfig();
		const asset = resolveSplTokenAsset(
			config,
			"USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB",
		);
		const rewritten = rewriteAmountPolicyErrorMessage(
			"requires manual approval for requested amount 2000000 within range Some(1000000)..=5000000",
			asset,
		);
		assert.equal(
			rewritten,
			"requires manual approval for requested amount 2 USD1 within range Some(1 USD1)..=5 USD1",
		);
	});
});
