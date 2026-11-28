import { ChevronDown, Download, Pause, Play, ShieldCheck } from "lucide-react";
import { useMemo, useState } from "react";
import type { TelemetryEvent } from "@incidentiq/contracts";
import type { TelemetrySource } from "../types";

export function EventTable({ events, full = false, source = "hosted-replay" }: { events: TelemetryEvent[]; full?: boolean; source?: TelemetrySource }) {
  const [query, setQuery] = useState(""); const [severity, setSeverity] = useState("all"); const [service, setService] = useState("all"); const [paused, setPaused] = useState(false); const [expanded, setExpanded] = useState<string>();
  const services = [...new Set(events.map((event) => event.service))];
  const filtered = useMemo(() => events.filter((event) => (severity === "all" || event.severity === severity) && (service === "all" || event.service === service) && `${event.message} ${event.id}`.toLowerCase().includes(query.toLowerCase())), [events, query, severity, service]);
  const download = () => { const blob = new Blob([filtered.map((event) => JSON.stringify(event)).join("\n")], { type: "application/x-ndjson" }); const link = document.createElement("a"); link.href = URL.createObjectURL(blob); link.download = "incidentiq-sanitized-logs.ndjson"; link.click(); URL.revokeObjectURL(link.href); };
  return <div className="log-viewer">
    {full && <div className="toolbar"><input aria-label="Search logs" placeholder="Search message or ID" value={query} onChange={(event) => setQuery(event.target.value)}/><select aria-label="Filter severity" value={severity} onChange={(event) => setSeverity(event.target.value)}><option value="all">All severities</option>{["debug", "info", "warn", "error", "critical"].map((item) => <option key={item}>{item}</option>)}</select><select aria-label="Filter service" value={service} onChange={(event) => setService(event.target.value)}><option value="all">All services</option>{services.map((item) => <option key={item}>{item}</option>)}</select><button className="secondary-button" onClick={() => setPaused(!paused)}>{paused ? <Play size={15}/> : <Pause size={15}/>} {paused ? "Resume" : "Pause"}</button><button className="secondary-button" onClick={download}><Download size={15}/>Download sanitized</button></div>}
    <div className="log-source"><span className="status-dot healthy"/>{source === "connected" ? "Connected collector telemetry" : "Synthetic telemetry replay"} <span>· {paused ? "Paused" : `${filtered.length} events`}</span></div>
    <div className="log-rows">{filtered.slice(full ? -300 : -5).reverse().map((event) => <div className="log-row-wrap" key={event.id}><button className="log-row" onClick={() => setExpanded(expanded === event.id ? undefined : event.id)}><time>{new Date(event.timestamp).toLocaleTimeString([], { hour12: false })}</time><span className={`severity ${event.severity}`}>{event.severity}</span><span className="log-service">{event.service}</span><code>{event.message}</code>{event.message.toLowerCase().includes("bearer") && <ShieldCheck size={14} aria-label="Contains detected sensitive value"/>}<ChevronDown className={expanded === event.id ? "rotated" : ""} size={15}/></button>{expanded === event.id && <pre className="log-detail">{JSON.stringify(event, null, 2)}</pre>}</div>)}</div>
    {!filtered.length && <div className="empty-state">No telemetry matches these filters.</div>}
  </div>;
}
