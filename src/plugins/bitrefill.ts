import type { CliPlugin, CliPluginContext } from "./types.js";

/**
 * Bitrefill plugin for purchasing gift cards with SOL or USDC on Solana.
 *
 * Bitrefill supports Solana payments since October 2024.
 * Payment methods: `solana` (native SOL), `usdc_solana` (USDC-SPL).
 */
export const bitrefillPlugin: CliPlugin = {
	name: "bitrefill",
	description: "Purchase gift cards with SOL or USDC via Bitrefill",

	register(_ctx: CliPluginContext): void {
		// Commands are registered in src/lib/bitrefill-cli.ts
		// This plugin provides the Bitrefill API client
	},
};

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** A fixed-denomination package for a Bitrefill product. */
export interface BitrefillPackage {
	value: number;
	price: number;
	/** Currency the price is denominated in (e.g. "BTC", "USD"). */
	currency?: string;
}

/** Bitrefill product search result / detail. */
export interface BitrefillProduct {
	id: string;
	name: string;
	description: string;
	currency: string;
	/** Variable-value range (min/max in the product's currency). */
	range?: { min: number; max: number };
	/** Fixed-denomination packages. */
	packages?: BitrefillPackage[];
	/** Supported payment method keys (e.g. "solana", "usdc_solana", "bitcoin"). */
	paymentMethods: string[];
	/** Product image URL. */
	imageUrl?: string;
}

/** Order returned by the Bitrefill create-order endpoint. */
export interface BitrefillOrder {
	orderId: string;
	/** Solana address to send payment to. */
	paymentAddress: string;
	/** Amount to send, in the payment asset's native units. */
	paymentAmount: number;
	/** Payment method used for this order. */
	paymentMethod: string;
	/** Human-readable status string. */
	status: string;
}

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------

/** Options for the BitrefillClient constructor. */
export interface BitrefillClientOptions {
	/** Override the base URL (useful for testing/mocking). */
	baseUrl?: string;
	/** Country code for search results (default: "US"). */
	country?: string;
	/** Request timeout in milliseconds (default: 15 000). */
	timeoutMs?: number;
}

/**
 * Bitrefill API client.
 *
 * Uses Bitrefill's internal web API via `fetch()`. Because this is not a
 * public/documented API, every response is validated with type guards and
 * the client fails gracefully when the API shape changes.
 */
export class BitrefillClient {
	private readonly baseUrl: string;
	private readonly country: string;
	private readonly timeoutMs: number;

	constructor(options?: BitrefillClientOptions) {
		this.baseUrl = options?.baseUrl ?? "https://www.bitrefill.com/api";
		this.country = options?.country ?? "US";
		this.timeoutMs = options?.timeoutMs ?? 15_000;
	}

	// ------------------------------------------------------------------
	// Public API
	// ------------------------------------------------------------------

	/**
	 * Search for Bitrefill products.
	 *
	 * @param query - Free-text search query (e.g. "amazon", "netflix").
	 * @returns Array of matching products (may be empty).
	 */
	async search(query: string): Promise<BitrefillProduct[]> {
		const url = new URL(`${this.baseUrl}/search`);
		url.searchParams.set("q", query);
		url.searchParams.set("country", this.country);
		url.searchParams.set("paymentMethod", "solana");

		const data = await this.fetchJson(url.toString());
		if (data === null) return [];

		// The response may be an array directly or wrapped in a `products` key.
		const raw: unknown[] = Array.isArray(data)
			? data
			: Array.isArray((data as Record<string, unknown>).products)
				? (data as Record<string, unknown>).products as unknown[]
				: [];

		const products: BitrefillProduct[] = [];
		for (const item of raw) {
			const parsed = this.parseProduct(item);
			if (parsed) products.push(parsed);
		}

		return products;
	}

	/**
	 * Get full product details by ID.
	 *
	 * @param id - Bitrefill product ID (slug or UUID).
	 * @returns Product details, or `null` if not found / request failed.
	 */
	async getProduct(id: string): Promise<BitrefillProduct | null> {
		const url = `${this.baseUrl}/product/${encodeURIComponent(id)}`;
		const data = await this.fetchJson(url);
		if (data === null) return null;

		return this.parseProduct(data);
	}

	/**
	 * Create an order (invoice) for a product.
	 *
	 * @param productId - Bitrefill product ID.
	 * @param value - Denomination value (in the product's currency).
	 * @param paymentMethod - "solana" for SOL or "usdc_solana" for USDC.
	 * @param quantity - Number of cards (default: 1).
	 * @returns Order with payment details, or `null` on failure.
	 */
	async createOrder(
		productId: string,
		value: number,
		paymentMethod: "solana" | "usdc_solana",
		quantity: number = 1,
	): Promise<BitrefillOrder | null> {
		const url = `${this.baseUrl}/order`;
		const body = {
			productId,
			quantity,
			value,
			paymentMethod,
		};

		const data = await this.fetchJson(url, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
		});

		if (data === null) return null;

		return this.parseOrder(data);
	}

	// ------------------------------------------------------------------
	// Private helpers
	// ------------------------------------------------------------------

	/**
	 * Perform a fetch request with timeout and error handling.
	 * Returns parsed JSON on success, `null` on any failure.
	 */
	private async fetchJson(url: string, init?: RequestInit): Promise<unknown> {
		try {
			const controller = new AbortController();
			const timer = setTimeout(() => controller.abort(), this.timeoutMs);

			const response = await fetch(url, {
				...init,
				signal: controller.signal,
				headers: {
					Accept: "application/json",
					"User-Agent": "AgentPay-Solana/1.0",
					...init?.headers,
				},
			});

			clearTimeout(timer);

			if (!response.ok) {
				const text = await response.text().catch(() => "(unreadable body)");
				console.error(
					`[Bitrefill] HTTP ${response.status} ${response.statusText} — ${url}\n${text}`,
				);
				return null;
			}

			return await response.json();
		} catch (err: unknown) {
			if (err instanceof DOMException && err.name === "AbortError") {
				console.error(
					`[Bitrefill] Request timed out after ${this.timeoutMs}ms — ${url}`,
				);
			} else if (err instanceof TypeError) {
				// Typically a network error (DNS failure, connection refused, etc.)
				console.error(
					`[Bitrefill] Network error — ${url}: ${(err as Error).message}`,
				);
			} else {
				console.error(
					`[Bitrefill] Unexpected error — ${url}: ${String(err)}`,
				);
			}
			return null;
		}
	}

	/**
	 * Parse an unknown value into a BitrefillProduct.
	 * Returns `null` if the data doesn't match the expected shape.
	 */
	private parseProduct(raw: unknown): BitrefillProduct | null {
		if (typeof raw !== "object" || raw === null) return null;

		const obj = raw as Record<string, unknown>;

		const id = this.str(obj, "id") ?? this.str(obj, "slug") ?? this.str(obj, "_id");
		const name = this.str(obj, "name");

		if (!id || !name) return null;

		const product: BitrefillProduct = {
			id,
			name,
			description: this.str(obj, "description") ?? "",
			currency: this.str(obj, "currency") ?? this.str(obj, "baseCurrency") ?? "USD",
			paymentMethods: this.strArray(obj, "paymentMethods") ?? [],
			imageUrl: this.str(obj, "imageUrl") ?? this.str(obj, "image") ?? undefined,
		};

		// Range (variable-value cards)
		if (obj.range && typeof obj.range === "object") {
			const r = obj.range as Record<string, unknown>;
			const min = typeof r.min === "number" ? r.min : undefined;
			const max = typeof r.max === "number" ? r.max : undefined;
			if (min !== undefined && max !== undefined) {
				product.range = { min, max };
			}
		}

		// Packages (fixed denominations)
		if (Array.isArray(obj.packages)) {
			const pkgs: BitrefillPackage[] = [];
			for (const p of obj.packages) {
				if (typeof p === "object" && p !== null) {
					const pObj = p as Record<string, unknown>;
					const value = typeof pObj.value === "number" ? pObj.value : undefined;
					const price = typeof pObj.price === "number" ? pObj.price : undefined;
					if (value !== undefined && price !== undefined) {
						pkgs.push({
							value,
							price,
							currency: typeof pObj.currency === "string" ? pObj.currency : undefined,
						});
					}
				}
			}
			if (pkgs.length > 0) product.packages = pkgs;
		}

		return product;
	}

	/**
	 * Parse an unknown value into a BitrefillOrder.
	 * Returns `null` if the data doesn't match the expected shape.
	 */
	private parseOrder(raw: unknown): BitrefillOrder | null {
		if (typeof raw !== "object" || raw === null) return null;

		const obj = raw as Record<string, unknown>;

		const orderId = this.str(obj, "id") ?? this.str(obj, "orderId") ?? this.str(obj, "_id");
		const paymentAddress =
			this.str(obj, "paymentAddress") ??
			this.str(obj, "address") ??
			this.nestedStr(obj, "payment", "address");
		const paymentAmount =
			this.num(obj, "paymentAmount") ??
			this.num(obj, "amount") ??
			this.nestedNum(obj, "payment", "amount");

		if (!orderId || !paymentAddress || paymentAmount === null) {
			console.error(
				"[Bitrefill] Could not parse order response — missing required fields " +
				"(orderId, paymentAddress, paymentAmount).",
			);
			return null;
		}

		return {
			orderId,
			paymentAddress,
			paymentAmount,
			paymentMethod:
				this.str(obj, "paymentMethod") ??
				this.nestedStr(obj, "payment", "method") ??
				"unknown",
			status: this.str(obj, "status") ?? "created",
		};
	}

	// ------------------------------------------------------------------
	// Type-safe field extractors
	// ------------------------------------------------------------------

	private str(obj: Record<string, unknown>, key: string): string | null {
		return typeof obj[key] === "string" ? (obj[key] as string) : null;
	}

	private num(obj: Record<string, unknown>, key: string): number | null {
		return typeof obj[key] === "number" ? (obj[key] as number) : null;
	}

	private strArray(obj: Record<string, unknown>, key: string): string[] | null {
		if (!Array.isArray(obj[key])) return null;
		return (obj[key] as unknown[]).filter((v): v is string => typeof v === "string");
	}

	private nestedStr(
		obj: Record<string, unknown>,
		outerKey: string,
		innerKey: string,
	): string | null {
		if (typeof obj[outerKey] !== "object" || obj[outerKey] === null) return null;
		return this.str(obj[outerKey] as Record<string, unknown>, innerKey);
	}

	private nestedNum(
		obj: Record<string, unknown>,
		outerKey: string,
		innerKey: string,
	): number | null {
		if (typeof obj[outerKey] !== "object" || obj[outerKey] === null) return null;
		return this.num(obj[outerKey] as Record<string, unknown>, innerKey);
	}
}
