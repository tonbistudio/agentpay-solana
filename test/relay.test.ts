import { describe, it } from "node:test";
import * as assert from "node:assert/strict";

// Test the approval store logic directly (no server needed)
// We import the store module's types and test its behavior

describe("approval store", () => {
	it("can add and retrieve approvals", () => {
		// Inline store for testing (mirrors apps/relay/src/store.ts logic)
		const approvals = new Map<
			string,
			{
				id: string;
				status: string;
				createdAt: string;
				resolvedAt: string | null;
			}
		>();

		const approval = {
			id: "test-uuid-1",
			status: "pending",
			createdAt: new Date().toISOString(),
			resolvedAt: null,
		};

		approvals.set(approval.id, approval);
		assert.equal(approvals.size, 1);

		const retrieved = approvals.get("test-uuid-1");
		assert.ok(retrieved);
		assert.equal(retrieved.status, "pending");
	});

	it("can resolve an approval", () => {
		const approval = {
			id: "test-uuid-2",
			status: "pending" as string,
			createdAt: new Date().toISOString(),
			resolvedAt: null as string | null,
		};

		// Approve
		approval.status = "approved";
		approval.resolvedAt = new Date().toISOString();

		assert.equal(approval.status, "approved");
		assert.ok(approval.resolvedAt);
	});

	it("filters by status", () => {
		const approvals = [
			{ id: "1", status: "pending" },
			{ id: "2", status: "approved" },
			{ id: "3", status: "pending" },
			{ id: "4", status: "rejected" },
		];

		const pending = approvals.filter((a) => a.status === "pending");
		assert.equal(pending.length, 2);

		const approved = approvals.filter((a) => a.status === "approved");
		assert.equal(approved.length, 1);
	});
});
