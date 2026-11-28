import type { ReactNode } from "react";
import type { Incident, InferenceMetric, Service, TelemetryEvent } from "@incidentiq/contracts";
import type { DemoScenario } from "../data/demo";
import type { TelemetrySource } from "../types";

export interface SharedProps {
  services: Service[];
  events: TelemetryEvent[];
  incidents: Incident[];
  metrics: InferenceMetric[];
  source: TelemetrySource;
  runScenario: (scenario: DemoScenario) => void;
}

export function PageHead({ eyebrow, title, copy, action }: { eyebrow: string; title: string; copy: string; action?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <span>{eyebrow}</span>
        <h1>{title}</h1>
        <p>{copy}</p>
      </div>
      {action}
    </div>
  );
}

export function logsLink(eventId: string): string {
  return `/logs?event=${encodeURIComponent(eventId)}`;
}
