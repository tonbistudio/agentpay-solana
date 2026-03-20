/**
 * AgentPay Solana Relay Server
 *
 * HTTP relay for remote manual approval workflows.
 * Flow: Daemon pushes pending approvals → Relay stores in-memory →
 *       Web UI polls → Admin approves/rejects → Relay notifies daemon.
 *
 * Runs on Hono (lightweight HTTP framework).
 * Uses in-memory store (swap for Valkey/Redis in production).
 */
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { approvalStore, type PendingApproval } from "./store.js";
import { z } from "zod";

const app = new Hono();

// Enable CORS for web UI
app.use("/*", cors());

// Health check
app.get("/health", (c) => c.json({ status: "ok", service: "agentpay-relay" }));

// --- Daemon-facing endpoints (push approvals, check status) ---

// Daemon pushes a new pending approval
const submitSchema = z.object({
	id: z.string().uuid(),
	agentKeyId: z.string().uuid(),
	action: z.object({
		type: z.string(),
		description: z.string(),
		amount: z.string(),
		recipient: z.string().optional(),
		asset: z.string().optional(),
	}),
	cluster: z.string(),
	daemonCallbackUrl: z.string().optional(),
});

app.post("/api/approvals", async (c) => {
	const body = await c.req.json();
	const parsed = submitSchema.safeParse(body);
	if (!parsed.success) {
		return c.json({ error: "Invalid request", details: parsed.error.flatten() }, 400);
	}

	const approval: PendingApproval = {
		id: parsed.data.id,
		agentKeyId: parsed.data.agentKeyId,
		action: parsed.data.action,
		cluster: parsed.data.cluster,
		daemonCallbackUrl: parsed.data.daemonCallbackUrl,
		status: "pending",
		createdAt: new Date().toISOString(),
		resolvedAt: null,
		resolvedBy: null,
	};

	approvalStore.add(approval);
	console.log(`[relay] New approval: ${approval.id} — ${approval.action.description}`);

	return c.json({ ok: true, id: approval.id }, 201);
});

// Daemon polls for resolution of a specific approval
app.get("/api/approvals/:id/status", (c) => {
	const id = c.req.param("id");
	const approval = approvalStore.get(id);
	if (!approval) {
		return c.json({ error: "Approval not found" }, 404);
	}
	return c.json({
		id: approval.id,
		status: approval.status,
		resolvedAt: approval.resolvedAt,
		resolvedBy: approval.resolvedBy,
	});
});

// --- Admin/Web UI-facing endpoints ---

// List all pending approvals
app.get("/api/approvals", (c) => {
	const status = c.req.query("status") || "pending";
	const approvals = approvalStore.list(status);
	return c.json({ approvals });
});

// Get a single approval's full details
app.get("/api/approvals/:id", (c) => {
	const id = c.req.param("id");
	const approval = approvalStore.get(id);
	if (!approval) {
		return c.json({ error: "Approval not found" }, 404);
	}
	return c.json(approval);
});

// Approve a pending request
app.post("/api/approvals/:id/approve", async (c) => {
	const id = c.req.param("id");
	const approval = approvalStore.get(id);
	if (!approval) {
		return c.json({ error: "Approval not found" }, 404);
	}
	if (approval.status !== "pending") {
		return c.json({ error: `Approval already ${approval.status}` }, 409);
	}

	approvalStore.resolve(id, "approved", "admin-web");
	console.log(`[relay] Approved: ${id}`);

	// Notify daemon callback if configured
	if (approval.daemonCallbackUrl) {
		try {
			await fetch(approval.daemonCallbackUrl, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ id, status: "approved" }),
			});
		} catch (err) {
			console.error(`[relay] Failed to notify daemon: ${err}`);
		}
	}

	return c.json({ ok: true, id, status: "approved" });
});

// Reject a pending request
app.post("/api/approvals/:id/reject", async (c) => {
	const id = c.req.param("id");
	const approval = approvalStore.get(id);
	if (!approval) {
		return c.json({ error: "Approval not found" }, 404);
	}
	if (approval.status !== "pending") {
		return c.json({ error: `Approval already ${approval.status}` }, 409);
	}

	approvalStore.resolve(id, "rejected", "admin-web");
	console.log(`[relay] Rejected: ${id}`);

	if (approval.daemonCallbackUrl) {
		try {
			await fetch(approval.daemonCallbackUrl, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ id, status: "rejected" }),
			});
		} catch (err) {
			console.error(`[relay] Failed to notify daemon: ${err}`);
		}
	}

	return c.json({ ok: true, id, status: "rejected" });
});

// --- Server startup ---

const port = parseInt(process.env.PORT || "3100", 10);

console.log("========================================");
console.log("  AgentPay Solana Relay Server");
console.log(`  Listening on http://localhost:${port}`);
console.log("========================================");

serve({ fetch: app.fetch, port });
