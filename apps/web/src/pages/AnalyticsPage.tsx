import { Clock3, ShieldCheck, Sparkles, TriangleAlert } from "lucide-react";
import type { InferenceMetric } from "@incidentiq/contracts";
import { MetricCard } from "../components/MetricCard";
import { PageHead, type SharedProps } from "./shared";

const SOURCE_LABELS: Record<InferenceMetric["source"], string> = {
  ON_DEVICE: "On device",
  IN_CLOUD: "Cloud",
  DETERMINISTIC: "Deterministic fallback"
};

export function AnalyticsPage({ incidents, events, metrics, services }: SharedProps) {
  const names = [...new Set([...services.map((service) => service.id), ...events.map((event) => event.service)])];
  const errorCounts = names
    .map((service) => ({
      label: service,
      count: events.filter((event) => event.service === service && (event.severity === "error" || event.severity === "critical")).length
    }))
    .sort((left, right) => right.count - left.count);
  const bySource = (Object.keys(SOURCE_LABELS) as InferenceMetric["source"][]).map((source) => {
    const requests = metrics.filter((metric) => metric.source === source);
    return {
      label: SOURCE_LABELS[source],
      count: requests.length,
      successes: requests.filter((metric) => metric.success).length,
      meanMs: requests.length ? Math.round(requests.reduce((sum, metric) => sum + metric.durationMs, 0) / requests.length) : undefined
    };
  });
  const answered = metrics.filter((metric) => metric.success && metric.source !== "DETERMINISTIC");
  const failures = Object.entries(
    metrics.reduce<Record<string, number>>((counts, metric) => {
      if (metric.errorCode) counts[metric.errorCode] = (counts[metric.errorCode] ?? 0) + 1;
      return counts;
    }, {})
  ).sort((left, right) => right[1] - left[1]);

  return (
    <>
      <PageHead eyebrow="Measured data only" title="Analytics" copy="Session data from locally stored incidents, telemetry, and recorded inference calls." />
      <section className="metric-grid">
        <MetricCard label="Incidents" value={incidents.length} detail={`${incidents.filter((incident) => incident.status === "resolved").length} resolved`} icon={TriangleAlert} />
        <MetricCard label="Model answers" value={`${answered.length}/${metrics.length}`} detail="Usable responses per attempted call" icon={Sparkles} />
        <MetricCard
          label="Redacted fields"
          value={metrics.reduce((sum, item) => sum + item.redactedFieldCount, 0)}
          detail="Before cloud requests"
          icon={ShieldCheck}
        />
        <MetricCard
          label="Mean model latency"
          value={answered.length ? `${Math.round(answered.reduce((sum, item) => sum + item.durationMs, 0) / answered.length)} ms` : "n/a"}
          detail="Successful calls only"
          icon={Clock3}
        />
      </section>
      <div className="dashboard-grid top-gap">
        <BarPanel eyebrow="Error distribution" title="By service" rows={errorCounts} empty="No error events yet." />
        <SourceComparison rows={bySource} />
        {failures.length > 0 && (
          <article className="panel">
            <div className="panel-head">
              <div>
                <span>Why models did not answer</span>
                <h2>Error codes</h2>
              </div>
            </div>
            <ul className="action-list">
              {failures.map(([code, count]) => (
                <li key={code}>
                  <code>{code}</code> x{count}
                </li>
              ))}
            </ul>
          </article>
        )}
      </div>
    </>
  );
}

function SourceComparison({ rows }: { rows: { label: string; count: number; successes: number; meanMs: number | undefined }[] }) {
  return (
    <article className="panel">
      <div className="panel-head"><div><span>Execution truth</span><h2>Actual source latency</h2></div></div>
      <div className="source-comparison">
        {rows.map((row) => <div key={row.label}><strong>{row.label}</strong><span>{row.count} requests</span><span>{row.successes} successful</span><time>{row.meanMs === undefined ? "No data" : `${row.meanMs}ms mean`}</time></div>)}
      </div>
    </article>
  );
}

function BarPanel({ eyebrow, title, rows, empty }: { eyebrow: string; title: string; rows: { label: string; count: number }[]; empty: string }) {
  const max = Math.max(1, ...rows.map((row) => row.count));
  return (
    <article className="panel">
      <div className="panel-head">
        <div>
          <span>{eyebrow}</span>
          <h2>{title}</h2>
        </div>
      </div>
      {rows.some((row) => row.count > 0) ? (
        <div className="bar-chart">
          {rows.map((row) => (
            <div key={row.label}>
              <span>{row.label}</span>
              <div>
                <i style={{ width: `${(row.count / max) * 100}%` }} />
              </div>
              <strong>{row.count}</strong>
            </div>
          ))}
        </div>
      ) : (
        <p className="panel-copy">{empty}</p>
      )}
    </article>
  );
}
