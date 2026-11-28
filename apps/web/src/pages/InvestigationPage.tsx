import { Activity, BrainCircuit, Check, Cloud, HardDrive, ShieldCheck, WifiOff } from "lucide-react";
import { Link } from "react-router-dom";
import type { Incident, InferenceMetric } from "@incidentiq/contracts";
import type { InvestigationProgress } from "../agents/orchestrator";
import type { InvestigationResult, InvestigationStage } from "../inference/types";
import { logsLink, PageHead } from "./shared";

type Preview = { original: string; sanitized: string; redactedCount: number; safeForCloud: boolean };

const STAGES: { id: InvestigationStage; label: string }[] = [
  { id: "log-analysis", label: "Log analysis" },
  { id: "root-cause", label: "Root cause" },
  { id: "debugging", label: "Debugging" },
  { id: "recovery", label: "Recovery" },
  { id: "verification", label: "Verification" }
];

interface InvestigationPageProps {
  incidents: Incident[];
  metrics: InferenceMetric[];
  investigation: InvestigationResult | undefined;
  progress: InvestigationProgress | undefined;
  investigating: boolean;
  preview: Preview | undefined;
}

export function InvestigationPage({ incidents, metrics, investigation, progress, investigating, preview }: InvestigationPageProps) {
  const incident = incidents.find((item) => item.id === investigation?.incidentId) ?? incidents.at(-1);
  const hypotheses = investigation?.stages.flatMap((stage) => stage.hypotheses) ?? [];
  const calls = investigation ? metrics.filter((metric) => metric.incidentId === investigation.incidentId) : [];
  const stoppedBy = calls.find((metric) => metric.errorCode)?.errorCode;

  return (
    <>
      <PageHead
        eyebrow="Bounded agent workflow"
        title="AI investigation"
        copy="Actual SDK sources and concise conclusions. No private chain-of-thought."
        action={
          investigating && (
            <span className="mode-label" role="status">
              <Activity size={14} />
              Request {Math.min((progress?.requestIndex ?? 0) + 1, progress?.totalRequests ?? 2)}/{progress?.totalRequests ?? 2}
            </span>
          )
        }
      />
      <div className="investigation-layout">
        <article className="panel">
          <div className="panel-head">
            <div>
              <span>Active pipeline</span>
              <h2>{incident ? <Link to={`/incidents/${incident.id}`}>{incident.title}</Link> : "No active investigation"}</h2>
            </div>
            <BrainCircuit size={18} />
          </div>
          <div className="investigation-progress">
            <progress max={5} value={progress?.completedStages ?? investigation?.stages.length ?? 0} />
            <small>{progress?.completedStages ?? investigation?.stages.length ?? 0}/5 stages complete</small>
          </div>
          <div className="agent-stages" aria-live="polite">
            {STAGES.map(({ id, label }, index) => {
              const stage = investigation?.stages.find((result) => result.stage === id);
              const active = progress?.activeStageIds.includes(id);
              const status = stage?.summary ?? (active ? "Running in current bounded request…" : investigation ? "Skipped for this bounded investigation." : investigating ? "Queued within bounded workflow…" : "Waiting for an incident");
              return (
                <div className={stage ? "complete" : "pending"} key={id}>
                  <span>{stage ? <Check size={14} /> : index + 1}</span>
                  <div>
                    <strong>{label}</strong>
                    <small>{status}</small>
                    {stage && (
                      <span className="stage-meta">
                        <em className="source-chip">{stage.source.replace("_", " ")}</em>
                        {stage.evidenceIds.slice(0, 3).map((eventId) => (
                          <Link key={eventId} className="evidence-chip" to={logsLink(eventId)}>
                            {eventId}
                          </Link>
                        ))}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </article>
        <article className="panel">
          <div className="panel-head">
            <div>
              <span>Execution truth</span>
              <h2>Inference sources</h2>
            </div>
          </div>
          {stoppedBy && <p className="inline-status error">Model unavailable for this incident: {stoppedBy}. Deterministic analysis filled every stage.</p>}
          {calls.length ? (
            calls
              .slice(-10)
              .reverse()
              .map((metric) => (
                <div className={`inference-row ${metric.success ? "success" : "failed"}`} key={metric.id}>
                  <span>
                    {metric.source === "ON_DEVICE" ? <HardDrive size={16} /> : metric.source === "IN_CLOUD" ? <Cloud size={16} /> : <ShieldCheck size={16} />}
                  </span>
                  <div>
                    <strong>{metric.stage}</strong>
                    <small>
                      {metric.success ? `${metric.model ?? metric.source} · success` : `AI unavailable · ${metric.errorCode ?? "INFERENCE_FAILED"} · deterministic fallback`}
                    </small>
                  </div>
                  <time>{metric.durationMs}ms</time>
                </div>
              ))
          ) : (
            <div className="empty-state">
              <WifiOff size={24} />
              <strong>No execution recorded</strong>
              <span>Run a scenario to start investigation.</span>
            </div>
          )}
        </article>
      </div>
      {hypotheses.length > 0 && (
        <article className="panel top-gap">
          <div className="panel-head">
            <div>
              <span>Ranked hypotheses</span>
              <h2>Where the failure most likely started</h2>
            </div>
          </div>
          <ol className="hypothesis-list">
            {hypotheses.map((hypothesis) => (
              <li key={hypothesis.id}>
                <div>
                  <strong>{hypothesis.affectedService}</strong>
                  <em className="source-chip">{hypothesis.source === "ai" ? "AI" : "Deterministic"}</em>
                  <span className="hypothesis-uncertainty">uncertainty: {hypothesis.uncertainty}</span>
                </div>
                <p>{hypothesis.description}</p>
                <span className="stage-meta">
                  {hypothesis.supportingEvidenceIds.slice(0, 4).map((eventId) => (
                    <Link key={eventId} className="evidence-chip" to={logsLink(eventId)}>
                      {eventId}
                    </Link>
                  ))}
                  {hypothesis.contradictoryEvidenceIds.map((eventId) => (
                    <Link key={eventId} className="evidence-chip contradicting" to={logsLink(eventId)} title="Contradicting evidence">
                      {eventId}
                    </Link>
                  ))}
                </span>
              </li>
            ))}
          </ol>
        </article>
      )}
      {preview && (
        <article className="panel top-gap">
          <div className="panel-head">
            <div>
              <span>Privacy firewall</span>
              <h2>Local sanitization preview</h2>
            </div>
            <span className="mode-label">{preview.redactedCount} redacted</span>
          </div>
          <div className="privacy-preview">
            <div>
              <strong>Original · local only</strong>
              <pre>{preview.original}</pre>
            </div>
            <div>
              <strong>Sanitized · cloud eligible: {preview.safeForCloud ? "yes" : "no"}</strong>
              <pre>{preview.sanitized}</pre>
            </div>
          </div>
        </article>
      )}
    </>
  );
}
