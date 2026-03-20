import { describe, it } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";

describe("skill pack", () => {
	const skillPath = path.join(import.meta.dirname, "..", "skills", "solpay", "SKILL.md");

	it("SKILL.md exists", () => {
		assert.ok(fs.existsSync(skillPath));
	});

	it("has valid frontmatter", () => {
		const content = fs.readFileSync(skillPath, "utf-8");
		assert.ok(content.startsWith("---"));

		// Extract frontmatter
		const endIdx = content.indexOf("---", 3);
		assert.ok(endIdx > 0);
		const frontmatter = content.slice(3, endIdx).trim();

		// Check required fields
		assert.ok(frontmatter.includes("name: solpay"));
		assert.ok(frontmatter.includes("description:"));
		assert.ok(frontmatter.includes("metadata:"));
	});

	it("includes key commands", () => {
		const content = fs.readFileSync(skillPath, "utf-8");
		assert.ok(content.includes("solpay wallet --json"));
		assert.ok(content.includes("solpay admin setup"));
		assert.ok(content.includes("solpay balance"));
		assert.ok(content.includes("solpay transfer"));
	});

	it("references USD1 mint address", () => {
		const content = fs.readFileSync(skillPath, "utf-8");
		assert.ok(content.includes("USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB"));
	});
});
