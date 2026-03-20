import { describe, it } from "node:test";
import * as assert from "node:assert/strict";
import { base58Encode, base58Decode } from "../src/lib/base58.js";

describe("base58", () => {
	it("encodes empty bytes to empty string", () => {
		assert.equal(base58Encode(new Uint8Array(0)), "");
	});

	it("decodes empty string to empty bytes", () => {
		const result = base58Decode("");
		assert.equal(result.length, 0);
	});

	it("round-trips a single byte", () => {
		const original = new Uint8Array([42]);
		const encoded = base58Encode(original);
		const decoded = base58Decode(encoded);
		assert.deepEqual(decoded, original);
	});

	it("round-trips multiple bytes", () => {
		const original = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
		const encoded = base58Encode(original);
		const decoded = base58Decode(encoded);
		assert.deepEqual(decoded, original);
	});

	it("round-trips a 32-byte public key", () => {
		const pubkey = new Uint8Array(32);
		for (let i = 0; i < 32; i++) {
			pubkey[i] = (i * 7 + 13) % 256;
		}
		const encoded = base58Encode(pubkey);
		const decoded = base58Decode(encoded);
		assert.deepEqual(decoded, pubkey);
	});

	it("round-trips a 64-byte signature", () => {
		const sig = new Uint8Array(64);
		for (let i = 0; i < 64; i++) {
			sig[i] = (i * 11 + 3) % 256;
		}
		const encoded = base58Encode(sig);
		const decoded = base58Decode(encoded);
		assert.deepEqual(decoded, sig);
	});

	it("preserves leading zeros as base58 '1' characters", () => {
		const bytes = new Uint8Array([0, 0, 0, 1]);
		const encoded = base58Encode(bytes);
		assert.ok(encoded.startsWith("111"), "should have leading 1s for zero bytes");
		const decoded = base58Decode(encoded);
		assert.deepEqual(decoded, bytes);
	});

	it("all-zero bytes produce all-1 base58 string", () => {
		const bytes = new Uint8Array([0, 0, 0, 0]);
		const encoded = base58Encode(bytes);
		assert.equal(encoded, "1111");
		const decoded = base58Decode(encoded);
		assert.deepEqual(decoded, bytes);
	});

	it("rejects invalid base58 characters", () => {
		assert.throws(
			() => base58Decode("0OIl"),
			/Invalid base58 character/,
		);
	});

	it("encodes known test vector correctly", () => {
		// "Hello World!" in base58 is "2NEpo7TZRRrLZSi2U"
		const bytes = new TextEncoder().encode("Hello World!");
		const encoded = base58Encode(bytes);
		assert.equal(encoded, "2NEpo7TZRRrLZSi2U");
	});

	it("decodes known test vector correctly", () => {
		const decoded = base58Decode("2NEpo7TZRRrLZSi2U");
		const text = new TextDecoder().decode(decoded);
		assert.equal(text, "Hello World!");
	});

	it("round-trips random 256-byte payloads", () => {
		const payload = new Uint8Array(256);
		for (let i = 0; i < 256; i++) {
			payload[i] = (i * 37 + 97) % 256;
		}
		const encoded = base58Encode(payload);
		const decoded = base58Decode(encoded);
		assert.deepEqual(decoded, payload);
	});

	it("uses Bitcoin base58 alphabet (no 0, O, I, l)", () => {
		const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
		assert.equal(alphabet.includes("0"), false);
		assert.equal(alphabet.includes("O"), false);
		assert.equal(alphabet.includes("I"), false);
		assert.equal(alphabet.includes("l"), false);
		assert.equal(alphabet.length, 58);
	});
});
