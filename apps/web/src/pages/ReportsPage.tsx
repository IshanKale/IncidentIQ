import { Clock3, FileJson, FileText, Server } from "lucide-react";
import type { Incident } from "@incidentiq/contracts";
import { downloadFile } from "../reports/exports";
import { buildIncidentReport, reportMarkdown } from "../reports/incidentReport";
import { PageHead, type SharedProps } from "./shared";

export function ReportsPage({ incidents, events, metrics }: SharedProps) {
  const exportReport = (incident: Incident, format: "md" | "json") => {
    const report = buildIncidentReport({ incident, events, metrics });
    if (format === "md") downloadFile(`${incident.id}.md`, reportMarkdown(report), "text/markdown");
    else downloadFile(`${incident.id}.json`, JSON.stringify(report, null, 2), "application/json");
  };

  return (
    <>
      <PageHead
        eyebrow="Durable incident knowledge"
        title="Reports"
        copy="Export the timeline, evidence, hypotheses, and inference record. Secrets are redacted before download."
      />
      <div className="report-grid">
        {incidents
          .slice()
          .reverse()
          .map((incident) => (
            <article className="panel" key={incident.id}>
              <div className="panel-head">
                <div>
                  <span>{incident.id}</span>
                  <h2>{incident.title}</h2>
                </div>
                <span className={`severity ${incident.severity}`}>{incident.severity}</span>
              </div>
              <p className="panel-copy">{incident.hypotheses[0]?.description ?? "No hypothesis yet."}</p>
              <div className="report-meta">
                <span>
                  <Clock3 size={14} />
                  {new Date(incident.createdAt).toLocaleString()}
                </span>
                <span>
                  <Server size={14} />
                  {incident.affectedServices.length} services
                </span>
                <span>{incident.status}</span>
              </div>
              <div className="button-row">
                <button className="secondary-button" onClick={() => exportReport(incident, "md")}>
                  <FileText size={15} />
                  Markdown
                </button>
                <button className="secondary-button" onClick={() => exportReport(incident, "json")}>
                  <FileJson size={15} />
                  JSON
                </button>
              </div>
            </article>
          ))}
        {!incidents.length && (
          <div className="empty-state">
            <FileText size={26} />
            <strong>No reports available</strong>
            <span>Resolved and active incidents appear here.</span>
          </div>
        )}
      </div>
    </>
  );
}
