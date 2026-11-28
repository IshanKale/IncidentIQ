import { ChevronDown, Download, Pause, Play, ShieldCheck } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { TelemetryEvent } from "@incidentiq/contracts";
import { DeterministicPrivacyFirewall } from "@incidentiq/privacy";
import { downloadFile, eventsToNdjson } from "../reports/exports";
import type { TelemetrySource } from "../types";

const SEVERITIES = ["debug", "info", "warn", "error", "critical"] as const;
const FULL_LIMIT = 300;
const COMPACT_LIMIT = 5;

interface EventTableProps {
  events: TelemetryEvent[];
  full?: boolean;
  source?: TelemetrySource;
  /** Event to expand, highlight, and scroll to, for example from an evidence link. */
  focusId?: string | undefined;
}

export function EventTable({ events, full = false, source = "hosted-replay", focusId }: EventTableProps) {
  const [query, setQuery] = useState("");
  const [severity, setSeverity] = useState("all");
  const [service, setService] = useState("all");
  const [frozen, setFrozen] = useState<TelemetryEvent[]>();
  const [expanded, setExpanded] = useState<string | undefined>(focusId);

  const shown = frozen ?? events;
  const services = useMemo(() => [...new Set(shown.map((event) => event.service))].sort(), [shown]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return shown.filter(
      (event) =>
        (severity === "all" || event.severity === severity) &&
        (service === "all" || event.service === service) &&
        (!needle || `${event.message} ${event.id}`.toLowerCase().includes(needle))
    );
  }, [query, service, severity, shown]);
  const sensitive = useMemo(() => {
    const firewall = new DeterministicPrivacyFirewall();
    return new Set(shown.filter((event) => firewall.sanitize(event.message).redactedCount > 0).map((event) => event.id));
  }, [shown]);

  const rows = useMemo(() => {
    const recent = filtered.slice(full ? -FULL_LIMIT : -COMPACT_LIMIT);
    const focused = focusId ? filtered.find((event) => event.id === focusId) : undefined;
    // Keep a linked event visible even when it is older than the row limit.
    return (focused && !recent.includes(focused) ? [focused, ...recent] : recent).reverse();
  }, [filtered, focusId, full]);

  useEffect(() => {
    if (!focusId) return;
    setExpanded(focusId);
    document.getElementById(rowId(focusId))?.scrollIntoView({ block: "center" });
  }, [focusId]);

  const newWhilePaused = frozen ? events.length - frozen.length : 0;

  return (
    <div className="log-viewer">
      {full && (
        <div className="toolbar">
          <input aria-label="Search logs" placeholder="Search message or ID" value={query} onChange={(event) => setQuery(event.target.value)} />
          <select aria-label="Filter severity" value={severity} onChange={(event) => setSeverity(event.target.value)}>
            <option value="all">All severities</option>
            {SEVERITIES.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
          <select aria-label="Filter service" value={service} onChange={(event) => setService(event.target.value)}>
            <option value="all">All services</option>
            {services.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
          <button className="secondary-button" onClick={() => setFrozen(frozen ? undefined : events)} aria-pressed={Boolean(frozen)}>
            {frozen ? <Play size={15} /> : <Pause size={15} />} {frozen ? "Resume" : "Pause"}
          </button>
          <button
            className="secondary-button"
            onClick={() => downloadFile("incidentiq-sanitized-logs.ndjson", eventsToNdjson(filtered), "application/x-ndjson")}
          >
            <Download size={15} />
            Download sanitized
          </button>
        </div>
      )}
      <div className="log-source">
        <span className="status-dot healthy" />
        {source === "connected" ? "Connected collector telemetry" : "Synthetic telemetry replay"}{" "}
        <span>
          · {filtered.length} events{frozen ? ` · paused, ${Math.max(0, newWhilePaused)} new` : ""}
        </span>
      </div>
      <div className="log-rows">
        {rows.map((event) => (
          <div className={`log-row-wrap ${event.id === focusId ? "focused" : ""}`} key={event.id} id={rowId(event.id)}>
            <button className="log-row" onClick={() => setExpanded(expanded === event.id ? undefined : event.id)} aria-expanded={expanded === event.id}>
              <time dateTime={event.timestamp}>{new Date(event.timestamp).toLocaleTimeString([], { hour12: false })}</time>
              <span className={`severity ${event.severity}`}>{event.severity}</span>
              <span className="log-service">{event.service}</span>
              <code>{event.message}</code>
              {sensitive.has(event.id) ? <ShieldCheck size={14} aria-label="Contains a value the privacy firewall redacts" /> : <span />}
              <ChevronDown className={expanded === event.id ? "rotated" : ""} size={15} />
            </button>
            {expanded === event.id && <pre className="log-detail">{JSON.stringify(event, null, 2)}</pre>}
          </div>
        ))}
      </div>
      {!filtered.length && <div className="empty-state">No telemetry matches these filters.</div>}
    </div>
  );
}

function rowId(eventId: string): string {
  return `event-${eventId}`;
}
