/**
 * Minimal base58 encoder/decoder (Bitcoin alphabet).
 *
 * Used for encoding transaction message bytes when communicating with the
 * Rust daemon's `solpay-agent sign` command.
 *
 * This avoids adding a runtime dependency on bs58 — the alphabet and algorithm
 * are identical to the one in @solana/web3.js and the Rust bs58 crate.
 */

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BASE = 58;
const ALPHABET_MAP = new Map<string, number>();
for (let i = 0; i < ALPHABET.length; i++) {
	ALPHABET_MAP.set(ALPHABET[i], i);
}

/** Encode a Uint8Array to a base58 string. */
export function base58Encode(bytes: Uint8Array): string {
	if (bytes.length === 0) return "";

	// Count leading zeros
	let zeros = 0;
	while (zeros < bytes.length && bytes[zeros] === 0) {
		zeros++;
	}

	// Convert to base58
	const size = Math.ceil(bytes.length * 138 / 100) + 1;
	const b58 = new Uint8Array(size);
	let length = 0;

	for (let i = zeros; i < bytes.length; i++) {
		let carry = bytes[i];
		let j = 0;
		for (let k = size - 1; k >= 0; k--, j++) {
			if (carry === 0 && j >= length) break;
			carry += 256 * b58[k];
			b58[k] = carry % BASE;
			carry = Math.floor(carry / BASE);
		}
		length = j;
	}

	// Skip leading zeros in base58 result
	let start = size - length;
	while (start < size && b58[start] === 0) {
		start++;
	}

	// Map to alphabet
	let result = ALPHABET[0].repeat(zeros);
	for (let i = start; i < size; i++) {
		result += ALPHABET[b58[i]];
	}

	return result;
}

/** Decode a base58 string to a Uint8Array. */
export function base58Decode(str: string): Uint8Array {
	if (str.length === 0) return new Uint8Array(0);

	// Count leading '1's (base58 zeros)
	let zeros = 0;
	while (zeros < str.length && str[zeros] === "1") {
		zeros++;
	}

	// Convert from base58
	const size = Math.ceil(str.length * 733 / 1000) + 1;
	const b256 = new Uint8Array(size);
	let length = 0;

	for (let i = zeros; i < str.length; i++) {
		const value = ALPHABET_MAP.get(str[i]);
		if (value === undefined) {
			throw new Error(`Invalid base58 character: ${str[i]}`);
		}

		let carry = value;
		let j = 0;
		for (let k = size - 1; k >= 0; k--, j++) {
			if (carry === 0 && j >= length) break;
			carry += BASE * b256[k];
			b256[k] = carry % 256;
			carry = Math.floor(carry / 256);
		}
		length = j;
	}

	// Skip leading zeros in byte result
	let start = size - length;
	while (start < size && b256[start] === 0) {
		start++;
	}

	const result = new Uint8Array(zeros + (size - start));
	// Leading zeros are already 0 in Uint8Array
	result.set(b256.subarray(start), zeros);

	return result;
}
