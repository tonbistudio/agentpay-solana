/**
 * Bitrefill utility module.
 *
 * Maps Bitrefill payment methods to Solana transfer types and provides
 * formatting helpers for Bitrefill amounts.
 */

/** Solana payment method identifiers used by Bitrefill. */
export type BitrefillPaymentMethod = "solana" | "usdc_solana";

/** Transfer type resolved from a Bitrefill payment method. */
export interface ResolvedPayment {
	/** "native" for SOL, or an SPL mint address for tokens. */
	type: "native" | "spl";
	/** Human-readable asset name. */
	asset: string;
	/** SPL token mint address (only for type === "spl"). */
	mint?: string;
	/** Decimal places for the asset. */
	decimals: number;
}

/** USDC mint on Solana mainnet. */
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

/**
 * Resolve a Bitrefill payment method string to a Solana transfer type.
 *
 * @param method - "solana" for native SOL, "usdc_solana" for USDC-SPL.
 * @returns ResolvedPayment with transfer type info.
 * @throws Error if the method is not a known Bitrefill Solana payment method.
 */
export function resolveBitrefillPaymentMethod(method: string): ResolvedPayment {
	switch (method) {
		case "solana":
			return {
				type: "native",
				asset: "SOL",
				decimals: 9,
			};
		case "usdc_solana":
			return {
				type: "spl",
				asset: "USDC",
				mint: USDC_MINT,
				decimals: 6,
			};
		default:
			throw new Error(
				`Unknown Bitrefill payment method: "${method}". ` +
				`Supported methods: "solana" (native SOL), "usdc_solana" (USDC-SPL).`,
			);
	}
}

/**
 * Format a Bitrefill monetary amount for display.
 *
 * @param amount - Numeric amount.
 * @param currency - Currency code (e.g. "USD", "EUR", "SOL").
 * @returns Formatted string like "$25.00 USD" or "0.5 SOL".
 */
export function formatBitrefillAmount(amount: number, currency: string): string {
	const upper = currency.toUpperCase();

	// Crypto amounts — no currency symbol
	if (upper === "SOL" || upper === "USDC") {
		return `${amount} ${upper}`;
	}

	// Fiat amounts — use locale formatting when possible
	try {
		const formatted = new Intl.NumberFormat("en-US", {
			style: "currency",
			currency: upper,
			minimumFractionDigits: 2,
			maximumFractionDigits: 2,
		}).format(amount);
		return `${formatted} ${upper}`;
	} catch {
		// Fallback for unknown currency codes
		return `${amount.toFixed(2)} ${upper}`;
	}
}

/**
 * Format a crypto amount with its native decimals for display.
 *
 * @param amount - Amount in the smallest unit (lamports, token base units).
 * @param decimals - Number of decimal places.
 * @param symbol - Asset symbol ("SOL", "USDC").
 * @returns Formatted string like "1.500000000 SOL".
 */
export function formatCryptoAmount(amount: number, decimals: number, symbol: string): string {
	const humanAmount = amount / Math.pow(10, decimals);
	return `${humanAmount.toFixed(decimals)} ${symbol}`;
}

/**
 * Check if a product supports Solana payments.
 *
 * @param paymentMethods - Array of payment method strings from a Bitrefill product.
 * @returns Array of supported Solana payment methods.
 */
export function getSolanaPaymentMethods(paymentMethods: string[]): BitrefillPaymentMethod[] {
	const solanaKeys: BitrefillPaymentMethod[] = ["solana", "usdc_solana"];
	return solanaKeys.filter((k) => paymentMethods.includes(k));
}
