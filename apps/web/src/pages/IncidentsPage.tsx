import { CheckCircle2 } from "lucide-react";
import { Link } from "react-router-dom";
import { PageHead, type SharedProps } from "./shared";

export function IncidentsPage({ incidents, source }: SharedProps) {
  return (
    <>
      <PageHead eyebrow="Incident history" title="Incidents" copy="Correlated failure groups with durable local evidence." />
      <article className="panel table-panel">
        <div className="incident-table table-header">
          <span>Incident</span>
          <span>Severity</span>
          <span>Status</span>
          <span>Services</span>
          <span>Detected</span>
        </div>
        {incidents
          .slice()
          .reverse()
          .map((incident) => (
            <Link className="incident-table" key={incident.id} to={`/incidents/${incident.id}`}>
              <span>
                <strong>{incident.title}</strong>
                <small>{incident.id}</small>
              </span>
              <span className={`severity ${incident.severity}`}>{incident.severity}</span>
              <span>{incident.status}</span>
              <span>{incident.affectedServices.join(", ")}</span>
              <time dateTime={incident.createdAt}>{new Date(incident.createdAt).toLocaleTimeString()}</time>
            </Link>
          ))}
        {!incidents.length && (
          <div className="empty-state">
            <CheckCircle2 size={28} />
            <strong>No incidents</strong>
            <span>{source === "connected" ? "Failures reported to the collector appear here." : "Run a demonstration scenario to create one."}</span>
          </div>
        )}
      </article>
    </>
  );
}
