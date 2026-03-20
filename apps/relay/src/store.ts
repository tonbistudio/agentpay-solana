/**
 * In-memory approval store.
 * In production, replace with Valkey/Redis for persistence and pub/sub.
 */

export interface PendingApproval {
	id: string;
	agentKeyId: string;
	action: {
		type: string;
		description: string;
		amount: string;
		recipient?: string;
		asset?: string;
	};
	cluster: string;
	daemonCallbackUrl?: string;
	status: "pending" | "approved" | "rejected" | "expired";
	createdAt: string;
	resolvedAt: string | null;
	resolvedBy: string | null;
}

class ApprovalStore {
	private approvals: Map<string, PendingApproval> = new Map();

	add(approval: PendingApproval): void {
		this.approvals.set(approval.id, approval);
	}

	get(id: string): PendingApproval | undefined {
		return this.approvals.get(id);
	}

	list(status?: string): PendingApproval[] {
		const all = Array.from(this.approvals.values());
		if (!status || status === "all") return all;
		return all.filter((a) => a.status === status);
	}

	resolve(id: string, status: "approved" | "rejected", resolvedBy: string): boolean {
		const approval = this.approvals.get(id);
		if (!approval || approval.status !== "pending") return false;
		approval.status = status;
		approval.resolvedAt = new Date().toISOString();
		approval.resolvedBy = resolvedBy;
		return true;
	}

	/** Expire approvals older than the given duration (ms). */
	expireOlderThan(maxAgeMs: number): number {
		const cutoff = Date.now() - maxAgeMs;
		let count = 0;
		for (const approval of this.approvals.values()) {
			if (
				approval.status === "pending" &&
				new Date(approval.createdAt).getTime() < cutoff
			) {
				approval.status = "expired";
				approval.resolvedAt = new Date().toISOString();
				count++;
			}
		}
		return count;
	}

	/** Clean up resolved/expired approvals older than maxAgeMs. */
	cleanup(maxAgeMs: number): number {
		const cutoff = Date.now() - maxAgeMs;
		let count = 0;
		for (const [id, approval] of this.approvals.entries()) {
			if (
				approval.status !== "pending" &&
				new Date(approval.resolvedAt || approval.createdAt).getTime() < cutoff
			) {
				this.approvals.delete(id);
				count++;
			}
		}
		return count;
	}

	get size(): number {
		return this.approvals.size;
	}
}

export const approvalStore = new ApprovalStore();

// Auto-expire pending approvals after 1 hour
setInterval(() => {
	const expired = approvalStore.expireOlderThan(60 * 60 * 1000);
	if (expired > 0) {
		console.log(`[relay] Expired ${expired} stale approval(s)`);
	}
	// Clean up resolved approvals after 24 hours
	const cleaned = approvalStore.cleanup(24 * 60 * 60 * 1000);
	if (cleaned > 0) {
		console.log(`[relay] Cleaned up ${cleaned} old approval(s)`);
	}
}, 60_000);
