import { describe, expect, it } from "vitest";
import type { Incident } from "@incidentiq/contracts";
import type { PendingInvestigation } from "../types";
import { MAX_PENDING_INVESTIGATIONS, nextResumableInvestigation, upsertPendingInvestigation } from "./pending";

const incident = (id: string): Incident => ({ id, title: id, severity: "error", status: "investigating", createdAt: "2026-11-28T00:00:00.000Z", affectedServices: [], eventIds: [], evidence: [], hypotheses: [], source: "hosted-replay" });

describe("pending investigation policy", () => {
  it("bounds and deduplicates queued incidents", () => {
    let queue: PendingInvestigation[] = [];
    for (let index = 0; index < 25; index += 1) queue = upsertPendingInvestigation(queue, { incident: incident(`i-${index}`), events: [], queuedAt: new Date(index * 1_000).toISOString(), attempts: 0, requiresCloudConsent: true });
    queue = upsertPendingInvestigation(queue, { incident: incident("i-24"), events: [], queuedAt: new Date().toISOString(), attempts: 1, requiresCloudConsent: true });
    expect(queue).toHaveLength(MAX_PENDING_INVESTIGATIONS);
    expect(queue.filter((entry) => entry.incident.id === "i-24")).toHaveLength(1);
  });

  it("resumes cloud work only when online with current consent", () => {
    const queue = upsertPendingInvestigation([], { incident: incident("i-1"), events: [], queuedAt: new Date().toISOString(), attempts: 0, requiresCloudConsent: true });
    expect(nextResumableInvestigation(queue, { online: true, cloudConsent: false, inferenceMode: "hybrid", outageSurvivalMode: false })).toBeUndefined();
    expect(nextResumableInvestigation(queue, { online: true, cloudConsent: true, inferenceMode: "hybrid", outageSurvivalMode: false })?.incident.id).toBe("i-1");
  });
});
