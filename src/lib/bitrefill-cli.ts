import { type Command } from "commander";
import { BitrefillClient, type BitrefillProduct, type BitrefillOrder } from "../plugins/bitrefill.js";
import {
	resolveBitrefillPaymentMethod,
	formatBitrefillAmount,
	getSolanaPaymentMethods,
	type BitrefillPaymentMethod,
} from "./bitrefill.js";

export function registerBitrefillCommands(program: Command): void {
	const client = new BitrefillClient();

	const bitrefill = program
		.command("bitrefill")
		.description("Bitrefill gift card purchasing (SOL + USDC on Solana)");

	// -----------------------------------------------------------------
	// bitrefill search
	// -----------------------------------------------------------------
	bitrefill
		.command("search")
		.description("Search for products on Bitrefill")
		.requiredOption("--query <text>", "Search query")
		.option("--json", "Output as JSON")
		.action(async (opts: { query: string; json?: boolean }) => {
			const products = await client.search(opts.query);

			if (products.length === 0) {
				console.log(`No results found for "${opts.query}".`);
				return;
			}

			if (opts.json) {
				console.log(JSON.stringify(products, null, 2));
				return;
			}

			// Table header
			const rows: string[][] = [["Name", "Price Range", "Solana Payment Methods"]];

			for (const p of products) {
				const priceRange = formatPriceRange(p);
				const solanaMethods = getSolanaPaymentMethods(p.paymentMethods);
				const methodsStr =
					solanaMethods.length > 0
						? solanaMethods.map(displayPaymentMethod).join(", ")
						: "(none)";

				rows.push([p.name, priceRange, methodsStr]);
			}

			printTable(rows);
			console.log(`\n${products.length} result(s) found.`);
		});

	// -----------------------------------------------------------------
	// bitrefill product
	// -----------------------------------------------------------------
	bitrefill
		.command("product")
		.description("Get product details")
		.requiredOption("--id <productId>", "Bitrefill product ID")
		.option("--json", "Output as JSON")
		.action(async (opts: { id: string; json?: boolean }) => {
			const product = await client.getProduct(opts.id);

			if (!product) {
				console.error(`Product not found: ${opts.id}`);
				process.exitCode = 1;
				return;
			}

			if (opts.json) {
				console.log(JSON.stringify(product, null, 2));
				return;
			}

			console.log(`Product: ${product.name}`);
			console.log(`ID:      ${product.id}`);
			console.log(`Currency: ${product.currency}`);

			if (product.description) {
				console.log(`\nDescription:\n  ${product.description}`);
			}

			// Denominations
			if (product.range) {
				console.log(
					`\nVariable value: ${formatBitrefillAmount(product.range.min, product.currency)} ` +
					`– ${formatBitrefillAmount(product.range.max, product.currency)}`,
				);
			}

			if (product.packages && product.packages.length > 0) {
				console.log("\nFixed denominations:");
				for (const pkg of product.packages) {
					const valueFmt = formatBitrefillAmount(pkg.value, product.currency);
					console.log(`  ${valueFmt}`);
				}
			}

			// Payment methods
			const solanaMethods = getSolanaPaymentMethods(product.paymentMethods);
			if (solanaMethods.length > 0) {
				console.log("\nSolana payment methods:");
				for (const m of solanaMethods) {
					const resolved = resolveBitrefillPaymentMethod(m);
					console.log(`  ${displayPaymentMethod(m)} (${resolved.asset})`);
				}
			} else {
				console.log("\nNo Solana payment methods available for this product.");
			}
		});

	// -----------------------------------------------------------------
	// bitrefill buy
	// -----------------------------------------------------------------
	bitrefill
		.command("buy")
		.description("Purchase a gift card")
		.requiredOption("--id <productId>", "Bitrefill product ID")
		.requiredOption("--amount <amount>", "Amount in product currency", parseFloat)
		.option(
			"--payment <method>",
			"Payment method: solana (SOL) or usdc_solana (USDC)",
			"usdc_solana",
		)
		.option("--broadcast", "Build and broadcast the payment transaction")
		.action(
			async (opts: {
				id: string;
				amount: number;
				payment: string;
				broadcast?: boolean;
			}) => {
				// Validate payment method
				const paymentMethod = opts.payment as BitrefillPaymentMethod;
				let resolved;
				try {
					resolved = resolveBitrefillPaymentMethod(paymentMethod);
				} catch (err) {
					console.error((err as Error).message);
					process.exitCode = 1;
					return;
				}

				if (Number.isNaN(opts.amount) || opts.amount <= 0) {
					console.error("Amount must be a positive number.");
					process.exitCode = 1;
					return;
				}

				console.log(
					`Creating order: ${formatBitrefillAmount(opts.amount, "USD")} ` +
					`of product ${opts.id}, paying with ${resolved.asset}...`,
				);

				const order = await client.createOrder(
					opts.id,
					opts.amount,
					paymentMethod,
				);

				if (!order) {
					console.error("Failed to create order. Check the product ID and try again.");
					process.exitCode = 1;
					return;
				}

				printOrderSummary(order, resolved.asset);

				if (opts.broadcast) {
					console.log("\n--- Transaction Broadcast ---");
					console.log(`Building ${resolved.asset} transfer to ${order.paymentAddress}...`);

					if (resolved.type === "native") {
						console.log(
							`  Amount: ${order.paymentAmount} SOL`,
						);
						// Wire into the signing pipeline:
						// 1. Build unsigned tx via buildNativeTransfer()
						// 2. Send to daemon via solpay-agent sign
						// 3. Reconstruct signed tx
						// 4. Broadcast via RPC
						console.log(
							"  Broadcast requires the signing daemon. " +
							"Use `solpay transfer-native` to send manually:\n" +
							`    solpay transfer-native --to ${order.paymentAddress} ` +
							`--amount ${order.paymentAmount} --broadcast`,
						);
					} else {
						console.log(
							`  Amount: ${order.paymentAmount} USDC`,
						);
						console.log(
							`  Mint:   ${resolved.mint}`,
						);
						console.log(
							"  Broadcast requires the signing daemon. " +
							"Use `solpay transfer` to send manually:\n" +
							`    solpay transfer --token usdc --to ${order.paymentAddress} ` +
							`--amount ${order.paymentAmount} --broadcast`,
						);
					}
				} else {
					console.log(
						"\nTo pay, run this command with --broadcast, or send manually:\n" +
						(resolved.type === "native"
							? `  solpay transfer-native --to ${order.paymentAddress} --amount ${order.paymentAmount} --broadcast`
							: `  solpay transfer --token usdc --to ${order.paymentAddress} --amount ${order.paymentAmount} --broadcast`),
					);
				}
			},
		);
}

// ---------------------------------------------------------------------------
// Display helpers
// ---------------------------------------------------------------------------

/** Map a Bitrefill payment method key to a human-readable label. */
function displayPaymentMethod(method: string): string {
	switch (method) {
		case "solana":
			return "SOL (Solana)";
		case "usdc_solana":
			return "USDC (Solana)";
		default:
			return method;
	}
}

/** Format the price range for a product in the search table. */
function formatPriceRange(product: BitrefillProduct): string {
	if (product.range) {
		return (
			`${formatBitrefillAmount(product.range.min, product.currency)} – ` +
			`${formatBitrefillAmount(product.range.max, product.currency)}`
		);
	}
	if (product.packages && product.packages.length > 0) {
		const values = product.packages.map((p) => p.value).sort((a, b) => a - b);
		if (values.length === 1) {
			return formatBitrefillAmount(values[0], product.currency);
		}
		return (
			`${formatBitrefillAmount(values[0], product.currency)} – ` +
			`${formatBitrefillAmount(values[values.length - 1], product.currency)}`
		);
	}
	return "—";
}

/** Print a simple aligned table to stdout. */
function printTable(rows: string[][]): void {
	if (rows.length === 0) return;

	// Compute column widths
	const colCount = rows[0].length;
	const widths = new Array<number>(colCount).fill(0);
	for (const row of rows) {
		for (let i = 0; i < colCount; i++) {
			widths[i] = Math.max(widths[i], (row[i] ?? "").length);
		}
	}

	// Print header
	const header = rows[0].map((cell, i) => cell.padEnd(widths[i])).join("  ");
	console.log(header);
	console.log(widths.map((w) => "-".repeat(w)).join("  "));

	// Print data rows
	for (let r = 1; r < rows.length; r++) {
		const line = rows[r].map((cell, i) => cell.padEnd(widths[i])).join("  ");
		console.log(line);
	}
}

/** Print order summary to stdout. */
function printOrderSummary(order: BitrefillOrder, asset: string): void {
	console.log("\n=== Order Created ===");
	console.log(`  Order ID:        ${order.orderId}`);
	console.log(`  Status:          ${order.status}`);
	console.log(`  Payment Method:  ${order.paymentMethod}`);
	console.log(`  Payment Address: ${order.paymentAddress}`);
	console.log(`  Amount:          ${order.paymentAmount} ${asset}`);
}
