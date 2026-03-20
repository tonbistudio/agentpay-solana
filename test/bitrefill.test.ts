import { describe, it } from "node:test";
import * as assert from "node:assert/strict";
import {
	resolveBitrefillPaymentMethod,
	formatBitrefillAmount,
	formatCryptoAmount,
	getSolanaPaymentMethods,
} from "../src/lib/bitrefill.js";

describe("bitrefill", () => {
	it("resolveBitrefillPaymentMethod maps 'solana' to native SOL transfer", () => {
		const resolved = resolveBitrefillPaymentMethod("solana");
		assert.equal(resolved.type, "native");
		assert.equal(resolved.asset, "SOL");
		assert.equal(resolved.decimals, 9);
		assert.equal(resolved.mint, undefined);
	});

	it("resolveBitrefillPaymentMethod maps 'usdc_solana' to USDC-SPL transfer", () => {
		const resolved = resolveBitrefillPaymentMethod("usdc_solana");
		assert.equal(resolved.type, "spl");
		assert.equal(resolved.asset, "USDC");
		assert.equal(resolved.decimals, 6);
		assert.equal(resolved.mint, "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
	});

	it("resolveBitrefillPaymentMethod rejects unsupported methods", () => {
		assert.throws(
			() => resolveBitrefillPaymentMethod("bitcoin"),
			/Unknown Bitrefill payment method: "bitcoin"/,
		);
		assert.throws(
			() => resolveBitrefillPaymentMethod("usdc_base"),
			/Unknown Bitrefill payment method: "usdc_base"/,
		);
	});

	it("formatBitrefillAmount formats crypto amounts without currency symbols", () => {
		assert.equal(formatBitrefillAmount(1.5, "SOL"), "1.5 SOL");
		assert.equal(formatBitrefillAmount(25, "USDC"), "25 USDC");
	});

	it("formatBitrefillAmount formats fiat amounts with locale formatting", () => {
		const usd = formatBitrefillAmount(25, "USD");
		assert.match(usd, /25/);
		assert.match(usd, /USD/);
	});

	it("formatBitrefillAmount handles unknown currency codes gracefully", () => {
		const result = formatBitrefillAmount(10, "XYZ_UNKNOWN_CURRENCY_123");
		assert.match(result, /10/);
	});

	it("formatCryptoAmount converts lamports to human-readable SOL", () => {
		const result = formatCryptoAmount(1_500_000_000, 9, "SOL");
		assert.equal(result, "1.500000000 SOL");
	});

	it("formatCryptoAmount converts USDC base units to human-readable", () => {
		const result = formatCryptoAmount(25_000_000, 6, "USDC");
		assert.equal(result, "25.000000 USDC");
	});

	it("getSolanaPaymentMethods filters to supported Solana methods", () => {
		const methods = getSolanaPaymentMethods([
			"bitcoin",
			"solana",
			"usdc_base",
			"usdc_solana",
			"lightning",
		]);
		assert.deepEqual(methods, ["solana", "usdc_solana"]);
	});

	it("getSolanaPaymentMethods returns empty for non-Solana methods", () => {
		const methods = getSolanaPaymentMethods([
			"bitcoin",
			"usdc_base",
			"usdt_eth",
		]);
		assert.deepEqual(methods, []);
	});

	it("getSolanaPaymentMethods preserves order", () => {
		const methods = getSolanaPaymentMethods(["usdc_solana", "solana"]);
		assert.deepEqual(methods, ["solana", "usdc_solana"]);
	});
});
