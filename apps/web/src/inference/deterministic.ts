import type { Hypothesis, TelemetryEvent } from "@incidentiq/contracts";
import type { RootCauseAnalysis } from "@incidentiq/telemetry/root-cause";
import type { InvestigationStage, StageConclusion } from "./types";

/**
 * The conclusion each stage reaches without a model. These run first, act as
 * the fallback for every AI stage, and are what offline or quota-limited
 * sessions show.
 */
export function deterministicConclusion(
  stage: InvestigationStage,
  analysis: RootCauseAnalysis,
  events: readonly TelemetryEvent[],
  current: readonly Hypothesis[] = analysis.hypotheses
): StageConclusion {
  const base = { stage, source: "DETERMINISTIC" as const, hypotheses: [] };
  const [origin] = analysis.suspects;
  const lead = analysis.hypotheses[0];

  switch (stage) {
    case "log-analysis": {
      const services = new Set(events.filter((event) => analysis.failureEventIds.includes(event.id)).map((event) => event.service));
      const patterns = analysis.patterns
        .slice(0, 3)
        .map((pattern) => `${humanize(pattern.eventType)} x${pattern.count} (${pattern.services.join(", ")})`);
      return {
        ...base,
        summary: analysis.failureEventIds.length
          ? `${analysis.failureEventIds.length} failure events across ${services.size} services. Patterns: ${patterns.join("; ")}.`
          : "No failure events in this window.",
        evidenceIds: analysis.patterns.map((pattern) => pattern.firstEventId).slice(0, 10),
        actions: []
      };
    }
    case "root-cause":
      return {
        ...base,
        summary: lead
          ? `${lead.description} Uncertainty: ${lead.uncertainty}.`
          : "No service stands out as the origin; collect more telemetry.",
        evidenceIds: lead?.supportingEvidenceIds ?? [],
        actions: [],
        hypotheses: analysis.hypotheses
      };
    case "debugging": {
      const gaps = analysis.suspects
        .filter((suspect) => suspect.failureCount === 0)
        .map((suspect) => `${suspect.service} sends no telemetry, so its state is inferred from callers.`);
      return {
        ...base,
        summary: origin
          ? `Confirm ${origin.service} first; ${origin.downstream.length} downstream failures depend on it.${gaps.length ? ` ${gaps.join(" ")}` : ""}`
          : "Nothing to debug yet.",
        evidenceIds: origin?.evidenceEventIds.slice(0, 5) ?? [],
        actions: lead?.verificationActions ?? []
      };
    }
    case "recovery": {
      const proposal = analysis.recovery;
      return {
        ...base,
        summary: proposal
          ? `Proposed sandbox action: ${proposal.type} on ${proposal.target}. ${proposal.reason} It runs only after human approval.`
          : "No allowlisted sandbox action matches the leading hypothesis. Recover manually.",
        evidenceIds: lead?.supportingEvidenceIds.slice(0, 5) ?? [],
        actions: proposal
          ? [`Approve ${proposal.type} for ${proposal.target}.`, `Watch ${[proposal.target, ...(origin?.downstream ?? [])].join(", ")} return to healthy.`]
          : []
      };
    }
    case "verification": {
      const known = new Set(events.map((event) => event.id));
      const cited = current.flatMap((hypothesis) => hypothesis.supportingEvidenceIds);
      const missing = cited.filter((id) => !known.has(id));
      const leadAi = current.find((hypothesis) => hypothesis.source === "ai");
      const notes = [missing.length ? `${missing.length} cited events are not in the incident.` : `All ${cited.length} cited events exist.`];
      if (leadAi && lead) {
        notes.push(
          leadAi.affectedService === lead.affectedService
            ? `AI and deterministic ranking agree on ${lead.affectedService}.`
            : `AI points at ${leadAi.affectedService}; deterministic ranking points at ${lead.affectedService}. Verify both.`
        );
      }
      for (const hypothesis of current.filter((item) => item.contradictoryEvidenceIds.length)) {
        notes.push(`${hypothesis.affectedService} has ${hypothesis.contradictoryEvidenceIds.length} contradicting event(s).`);
      }
      return {
        ...base,
        summary: notes.join(" "),
        evidenceIds: current.flatMap((hypothesis) => hypothesis.contradictoryEvidenceIds).slice(0, 10),
        actions: []
      };
    }
  }
}

function humanize(eventType: string): string {
  return eventType.replace(/[._-]+/gu, " ");
}
