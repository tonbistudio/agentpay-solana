/**
 * AgentPay Solana Web Approval Console
 *
 * Standalone React page (no Next.js required — can be served statically or via the relay).
 * Polls the relay server for pending approvals and allows admin to approve/reject.
 */
"use client";

import { useCallback, useEffect, useState } from "react";

interface ApprovalAction {
	type: string;
	description: string;
	amount: string;
	recipient?: string;
	asset?: string;
}

interface PendingApproval {
	id: string;
	agentKeyId: string;
	action: ApprovalAction;
	cluster: string;
	status: "pending" | "approved" | "rejected" | "expired";
	createdAt: string;
	resolvedAt: string | null;
	resolvedBy: string | null;
}

const RELAY_URL = process.env.NEXT_PUBLIC_RELAY_URL || "http://localhost:3100";

async function fetchApprovals(status = "pending"): Promise<PendingApproval[]> {
	const res = await fetch(`${RELAY_URL}/api/approvals?status=${status}`);
	if (!res.ok) throw new Error(`Failed to fetch: ${res.status}`);
	const data = await res.json();
	return data.approvals;
}

async function resolveApproval(id: string, action: "approve" | "reject"): Promise<void> {
	const res = await fetch(`${RELAY_URL}/api/approvals/${id}/${action}`, {
		method: "POST",
	});
	if (!res.ok) {
		const data = await res.json();
		throw new Error(data.error || `Failed to ${action}`);
	}
}

function formatTime(iso: string): string {
	return new Date(iso).toLocaleString();
}

function ApprovalCard({
	approval,
	onResolve,
}: {
	approval: PendingApproval;
	onResolve: () => void;
}) {
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const handleAction = async (action: "approve" | "reject") => {
		setLoading(true);
		setError(null);
		try {
			await resolveApproval(approval.id, action);
			onResolve();
		} catch (err: any) {
			setError(err.message);
		} finally {
			setLoading(false);
		}
	};

	return (
		<div
			style={{
				border: "1px solid #333",
				borderRadius: "8px",
				padding: "16px",
				marginBottom: "12px",
				backgroundColor: "#1a1a2e",
			}}
		>
			<div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px" }}>
				<span style={{ fontWeight: "bold", color: "#e0e0e0" }}>
					{approval.action.description}
				</span>
				<span
					style={{
						fontSize: "12px",
						color: "#888",
						fontFamily: "monospace",
					}}
				>
					{approval.id.slice(0, 8)}...
				</span>
			</div>

			<div style={{ fontSize: "14px", color: "#aaa", marginBottom: "8px" }}>
				<div>Amount: <strong style={{ color: "#4fc3f7" }}>{approval.action.amount}</strong> {approval.action.asset || ""}</div>
				{approval.action.recipient && (
					<div>
						To:{" "}
						<code style={{ fontSize: "12px" }}>
							{approval.action.recipient.slice(0, 8)}...{approval.action.recipient.slice(-4)}
						</code>
					</div>
				)}
				<div>Cluster: {approval.cluster}</div>
				<div>Requested: {formatTime(approval.createdAt)}</div>
			</div>

			{error && <div style={{ color: "#ff5252", fontSize: "13px", marginBottom: "8px" }}>{error}</div>}

			{approval.status === "pending" && (
				<div style={{ display: "flex", gap: "8px" }}>
					<button
						onClick={() => handleAction("approve")}
						disabled={loading}
						style={{
							padding: "8px 20px",
							backgroundColor: "#4caf50",
							color: "white",
							border: "none",
							borderRadius: "4px",
							cursor: loading ? "wait" : "pointer",
							fontWeight: "bold",
						}}
					>
						{loading ? "..." : "Approve"}
					</button>
					<button
						onClick={() => handleAction("reject")}
						disabled={loading}
						style={{
							padding: "8px 20px",
							backgroundColor: "#f44336",
							color: "white",
							border: "none",
							borderRadius: "4px",
							cursor: loading ? "wait" : "pointer",
							fontWeight: "bold",
						}}
					>
						{loading ? "..." : "Reject"}
					</button>
				</div>
			)}

			{approval.status !== "pending" && (
				<div
					style={{
						color: approval.status === "approved" ? "#4caf50" : "#f44336",
						fontWeight: "bold",
					}}
				>
					{approval.status.toUpperCase()}
					{approval.resolvedAt && ` at ${formatTime(approval.resolvedAt)}`}
				</div>
			)}
		</div>
	);
}

export default function Home() {
	const [approvals, setApprovals] = useState<PendingApproval[]>([]);
	const [tab, setTab] = useState<"pending" | "all">("pending");
	const [error, setError] = useState<string | null>(null);
	const [lastRefresh, setLastRefresh] = useState<Date>(new Date());

	const refresh = useCallback(async () => {
		try {
			const data = await fetchApprovals(tab);
			setApprovals(data);
			setError(null);
			setLastRefresh(new Date());
		} catch (err: any) {
			setError(err.message);
		}
	}, [tab]);

	// Poll every 3 seconds
	useEffect(() => {
		refresh();
		const interval = setInterval(refresh, 3000);
		return () => clearInterval(interval);
	}, [refresh]);

	return (
		<div
			style={{
				maxWidth: "700px",
				margin: "0 auto",
				padding: "24px",
				fontFamily: "system-ui, -apple-system, sans-serif",
				color: "#e0e0e0",
				backgroundColor: "#0d1117",
				minHeight: "100vh",
			}}
		>
			<h1 style={{ fontSize: "24px", marginBottom: "4px" }}>AgentPay Solana</h1>
			<p style={{ color: "#888", marginBottom: "24px", fontSize: "14px" }}>
				Manual Approval Console
			</p>

			<div style={{ display: "flex", gap: "8px", marginBottom: "16px" }}>
				<button
					onClick={() => setTab("pending")}
					style={{
						padding: "6px 16px",
						backgroundColor: tab === "pending" ? "#1976d2" : "#333",
						color: "white",
						border: "none",
						borderRadius: "4px",
						cursor: "pointer",
					}}
				>
					Pending
				</button>
				<button
					onClick={() => setTab("all")}
					style={{
						padding: "6px 16px",
						backgroundColor: tab === "all" ? "#1976d2" : "#333",
						color: "white",
						border: "none",
						borderRadius: "4px",
						cursor: "pointer",
					}}
				>
					All
				</button>
				<span style={{ marginLeft: "auto", fontSize: "12px", color: "#666", alignSelf: "center" }}>
					Last refresh: {lastRefresh.toLocaleTimeString()}
				</span>
			</div>

			{error && (
				<div
					style={{
						backgroundColor: "#2d1515",
						border: "1px solid #5c2020",
						borderRadius: "8px",
						padding: "12px",
						marginBottom: "16px",
						color: "#ff8a80",
						fontSize: "14px",
					}}
				>
					Relay connection error: {error}
				</div>
			)}

			{approvals.length === 0 && !error && (
				<div
					style={{
						textAlign: "center",
						padding: "40px",
						color: "#666",
					}}
				>
					{tab === "pending"
						? "No pending approvals"
						: "No approvals found"}
				</div>
			)}

			{approvals.map((a) => (
				<ApprovalCard key={a.id} approval={a} onResolve={refresh} />
			))}
		</div>
	);
}
