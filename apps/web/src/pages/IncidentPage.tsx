import { BrainCircuit, Check, RotateCcw, ShieldCheck, XCircle } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import type { Incident, TelemetryEvent } from "@incidentiq/contracts";
import { recoveryTarget } from "../recovery/target";
import { logsLink, PageHead } from "./shared";

interface IncidentPageProps {
  incident: Incident | undefined;
  events: TelemetryEvent[];
  onRecover: (id: string) => void;
}

export function IncidentPage({ incident, events, onRecover }: IncidentPageProps) {
  const [approved, setApproved] = useState(false);
  if (!incident) {
    return (
      <div className="empty-state">
        <XCircle size={28} />
        <strong>Incident not found</strong>
        <Link to="/incidents">Return to incidents</Link>
      </div>
    );
  }

  const byId = new Map(events.map((event) => [event.id, event]));
  const timeline = incident.eventIds.map((id) => byId.get(id)).filter((event): event is TelemetryEvent => Boolean(event));
  const [hypothesis, ...others] = incident.hypotheses;
  const target = incident.source === "connected" ? recoveryTarget(incident) : undefined;

  return (
    <>
      <PageHead
        eyebrow={incident.id}
        title={incident.title}
        copy={`${incident.affectedServices.length} services affected · ${incident.source === "hosted-replay" ? "Synthetic hosted replay" : "Connected collector"}`}
        action={<span className={`severity ${incident.severity}`}>{incident.severity}</span>}
      />
      <div className="detail-grid">
        <section className="detail-main">
          <article className="panel">
            <div className="panel-head">
              <div>
                <span>Root cause analysis</span>
                <h2>Probable failure origin</h2>
              </div>
              <BrainCircuit size={19} />
            </div>
            <div className="root-cause">
              <strong>{hypothesis?.affectedService ?? "Pending analysis"}</strong>
              {hypothesis && <em className="source-chip">{hypothesis.source === "ai" ? "AI" : "Deterministic"}</em>}
              <p>{hypothesis?.description ?? "The investigation has not produced a hypothesis yet."}</p>
              <div className="confidence">
                <ShieldCheck size={15} />
                Uncertainty: {hypothesis?.uncertainty ?? "unverified"}
                {hypothesis?.contradictoryEvidenceIds.length ? ` · ${hypothesis.contradictoryEvidenceIds.length} contradicting event(s)` : ""}
              </div>
            </div>
          </article>
          <article className="panel">
            <div className="panel-head">
              <div>
                <span>Evidence</span>
                <h2>Supporting telemetry</h2>
              </div>
            </div>
            {incident.evidence.map((evidence) => {
              const event = byId.get(evidence.eventId);
              return (
                <Link className="evidence-row" to={logsLink(evidence.eventId)} key={evidence.id}>
                  <span title={evidence.id}>{evidence.id}</span>
                  <div>
                    <strong>{evidence.summary}</strong>
                    <small>{event ? `${event.service} · ${new Date(event.timestamp).toLocaleTimeString()}` : "Event left the buffer; unverified"}</small>
                  </div>
                  <span className={event ? "verified" : "unverified"}>{event ? "Verified" : "Missing"}</span>
                </Link>
              );
            })}
          </article>
          <article className="panel">
            <div className="panel-head">
              <div>
                <span>Timeline</span>
                <h2>Incident progression</h2>
              </div>
            </div>
            <div className="timeline">
              {timeline.map((event) => (
                <div key={event.id}>
                  <span className={`timeline-dot ${event.severity}`} />
                  <time dateTime={event.timestamp}>{new Date(event.timestamp).toLocaleTimeString()}</time>
                  <p>
                    <strong>{event.service}</strong>
                    {event.message}
                  </p>
                </div>
              ))}
            </div>
          </article>
        </section>
        <aside className="detail-side">
          <article className="panel">
            <div className="panel-head">
              <div>
                <span>Recovery</span>
                <h2>Human approval required</h2>
              </div>
            </div>
            <div className="recovery-action">
              <RotateCcw size={18} />
              <div>
                <strong>{target ? `Restore ${target} in the sandbox` : "Restore simulated dependency"}</strong>
                <p>
                  {incident.source === "connected" && !target
                    ? "No allowlisted target matches this incident yet."
                    : "Clears this scenario's failure state only. No arbitrary commands execute."}
                </p>
              </div>
            </div>
            {incident.status === "resolved" ? (
              <div className="success-banner">
                <Check size={16} />
                Recovery verified
              </div>
            ) : (
              <>
                <label className="approval">
                  <input type="checkbox" checked={approved} onChange={(event) => setApproved(event.target.checked)} />I approve this sandbox action
                </label>
                <button disabled={!approved} className="primary-button full" onClick={() => onRecover(incident.id)}>
                  Approve and execute
                </button>
              </>
            )}
          </article>
          <article className="panel">
            <span className="field-label">Verification steps</span>
            {hypothesis?.verificationActions.length ? (
              <ol className="action-list">
                {hypothesis.verificationActions.map((action) => (
                  <li key={action}>{action}</li>
                ))}
              </ol>
            ) : (
              <p className="panel-copy">None yet.</p>
            )}
            <span className="field-label">Alternative explanations</span>
            {others.length || hypothesis?.alternatives.length ? (
              <ul className="action-list">
                {others.map((other) => (
                  <li key={other.id}>
                    <strong>{other.affectedService}</strong> ({other.uncertainty}): {other.description}
                  </li>
                ))}
                {!others.length && hypothesis?.alternatives.map((alternative) => <li key={alternative}>{alternative}</li>)}
              </ul>
            ) : (
              <p className="panel-copy">No validated alternative supplied.</p>
            )}
          </article>
        </aside>
      </div>
    </>
  );
}
