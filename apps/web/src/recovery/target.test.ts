import { describe, expect, it } from "vitest";
import type { Hypothesis, Incident } from "@incidentiq/contracts";
import { recoveryTarget } from "./target";

const incident = (overrides: Partial<Incident>): Incident => ({
  id: "inc-1",
  title: "t",
  severity: "error",
  status: "investigating",
  createdAt: "2026-11-28T10:00:00.000Z",
  affectedServices: ["gateway"],
  eventIds: [],
  evidence: [],
  hypotheses: [],
  source: "connected",
  ...overrides
});

const lead = (affectedService: string) => ({ affectedService }) as Hypothesis;

describe("recoveryTarget", () => {
  it("prefers an allowlisted leading hypothesis", () => {
    expect(recoveryTarget(incident({ hypotheses: [lead("inventory")], evidence: [{ id: "e", eventId: "e", summary: "database down", deterministic: true }] }))).toBe(
      "inventory"
    );
  });

  it("falls back to evidence text, then affected services, and never to a non-allowlisted service", () => {
    expect(recoveryTarget(incident({ hypotheses: [lead("gateway")], evidence: [{ id: "e", eventId: "e", summary: "PostgreSQL database refused", deterministic: true }] }))).toBe(
      "database"
    );
    expect(recoveryTarget(incident({ affectedServices: ["gateway", "orders"] }))).toBe("orders");
    expect(recoveryTarget(incident({}))).toBeUndefined();
  });
});
