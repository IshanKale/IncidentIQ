import { useEffect, useMemo, useRef, useState } from "react";
import { Navigate, Route, Routes, useParams } from "react-router-dom";
import type { Incident, InferenceMetric, Service, TelemetryEvent } from "@incidentiq/contracts";
import { DeterministicPrivacyFirewall } from "@incidentiq/privacy";
import { InvestigationOrchestrator } from "./agents/orchestrator";
import { HybridInferenceEngine } from "./inference/engine";
import type { InvestigationResult, ModelReadiness } from "./inference/types";
import { Layout } from "./components/Layout";
import { buildScenario, demoServices, healthyEvents, type DemoScenario } from "./data/demo";
import { AnalyticsPage, IncidentPage, IncidentsPage, LogsPage, MonitoringPage, OverviewPage, ReportsPage, ServiceMapPage } from "./pages/Pages";
import { IntegratedInvestigationPage, IntegratedSettingsPage } from "./pages/IntegratedPages";
import { clearLocalData, enforceRetention, loadSettings, persistIncident, persistSettings } from "./storage/db";
import { executeCollectorRecovery, fetchCollectorSnapshot } from "./services/collector";
import type { AppSettings, CollectorStatus, TelemetrySource } from "./types";

const defaultSettings: AppSettings = { inferenceMode: "hybrid", cloudConsent: false, retentionDays: 7, collectorUrl: "http://localhost:8787", theme: "dark" };

export function App() {
  const firewall = useMemo(() => new DeterministicPrivacyFirewall(), []);
  const engine = useMemo(() => new HybridInferenceEngine(firewall), [firewall]);
  const orchestrator = useMemo(() => new InvestigationOrchestrator(engine), [engine]);
  const [services, setServices] = useState<Service[]>(demoServices); const [events, setEvents] = useState<TelemetryEvent[]>(healthyEvents); const [incidents, setIncidents] = useState<Incident[]>([]); const [metrics, setMetrics] = useState<InferenceMetric[]>([]); const [settings, setSettings] = useState<AppSettings>(defaultSettings);
  const [investigation, setInvestigation] = useState<InvestigationResult>();
  const [investigating, setInvestigating] = useState(false);
  const [readiness, setReadiness] = useState<ModelReadiness>(engine.getReadiness());
  const [privacyPreview, setPrivacyPreview] = useState<{ original: string; sanitized: string; redactedCount: number; safeForCloud: boolean }>();
  const [source, setSource] = useState<TelemetrySource>("hosted-replay");
  const [collectorStatus, setCollectorStatus] = useState<CollectorStatus>("idle");
  const [collectorMessage, setCollectorMessage] = useState("Hosted replay selected. Local collector is not contacted.");
  const investigatedIds = useRef(new Set<string>());
  useEffect(() => { void loadSettings().then((saved) => saved && setSettings(saved)).catch(() => undefined); }, []);
  useEffect(() => { void persistSettings(settings).catch(() => undefined); void enforceRetention(settings.retentionDays).catch(() => undefined); }, [settings]);
  useEffect(() => {
    if (source !== "connected") return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      setCollectorStatus((status) => status === "connected" ? status : "connecting");
      try {
        const snapshot = await fetchCollectorSnapshot(settings.collectorUrl, import.meta.env.VITE_COLLECTOR_TOKEN ?? "", controller.signal);
        if (controller.signal.aborted) return;
        setEvents(snapshot.events.slice(-2_000)); setServices(snapshot.services); setIncidents(snapshot.incidents.slice(-100));
        setCollectorStatus("connected"); setCollectorMessage(`Connected to ${settings.collectorUrl}. ${snapshot.events.length} buffered events.`);
      } catch (error) {
        if (controller.signal.aborted) return;
        setCollectorStatus("error"); setCollectorMessage(error instanceof Error ? error.message : "Collector connection failed");
      }
      if (!controller.signal.aborted) timer = setTimeout(() => void poll(), 2_000);
    };
    void poll();
    return () => { controller.abort(); if (timer) clearTimeout(timer); };
  }, [settings.collectorUrl, source]);
  useEffect(() => {
    if (source !== "connected") return;
    const incident = [...incidents].reverse().find((item) => item.status !== "resolved" && !investigatedIds.current.has(item.id));
    if (!incident) return;
    const incidentEvents = events.filter((event) => incident.eventIds.includes(event.id));
    if (!incidentEvents.length) return;
    investigatedIds.current.add(incident.id);
    setPrivacyPreview(firewall.preview(incidentEvents.map((event) => event.message).join("\n")));
    setInvestigating(true);
    setInvestigation(undefined);
    void persistIncident(incident, incidentEvents).catch(() => undefined);
    void orchestrator.investigate({ incident, events: incidentEvents, mode: settings.inferenceMode, cloudConsent: settings.cloudConsent }).then((outcome) => {
      setInvestigation(outcome);
      setMetrics((current) => [...current, ...outcome.metrics].slice(-500));
      const generated = outcome.stages.flatMap((stage) => stage.hypotheses);
      if (generated.length) setIncidents((current) => current.map((item) => item.id === incident.id ? { ...item, hypotheses: generated } : item));
    }).finally(() => setInvestigating(false));
  }, [events, firewall, incidents, orchestrator, settings.cloudConsent, settings.inferenceMode, source]);
  const runScenario = (scenario: DemoScenario) => {
    if (source !== "hosted-replay") return;
    const result = buildScenario(scenario);
    setServices(result.services); setEvents((current) => [...current, ...result.events].slice(-2_000)); setIncidents((current) => [...current, result.incident].slice(-100)); void persistIncident(result.incident, result.events).catch(() => undefined);
    setPrivacyPreview(firewall.preview(result.events.map((event) => event.message).join("\n")));
    setInvestigating(true); setInvestigation(undefined);
    void orchestrator.investigate({ incident: result.incident, events: result.events, mode: settings.inferenceMode, cloudConsent: settings.cloudConsent }).then((outcome) => {
      setInvestigation(outcome); setMetrics((current) => [...current, ...outcome.metrics].slice(-500));
      const generated = outcome.stages.flatMap((stage) => stage.hypotheses);
      if (generated.length) setIncidents((current) => current.map((incident) => incident.id === result.incident.id ? { ...incident, hypotheses: generated } : incident));
    }).finally(() => setInvestigating(false));
  };
  const recover = async (id: string) => {
    if (source === "connected") {
      const incident = incidents.find((item) => item.id === id);
      const allowedTargets = ["database", "payments", "inventory", "orders"];
      const evidenceText = incident?.evidence.map((item) => item.summary.toLowerCase()).join(" ") ?? "";
      const target = incident?.hypotheses[0]?.affectedService ?? allowedTargets.find((candidate) => evidenceText.includes(candidate)) ?? incident?.affectedServices.find((service) => allowedTargets.includes(service));
      if (!target || !["database", "payments", "inventory", "orders"].includes(target)) { setCollectorStatus("error"); setCollectorMessage("No allowlisted recovery target exists for this incident."); return; }
      try { await executeCollectorRecovery(settings.collectorUrl, import.meta.env.VITE_COLLECTOR_TOKEN ?? "", { incidentId: id, type: "restore-service", target }); setCollectorMessage(`Approved restore-service action succeeded for ${target}.`); }
      catch (error) { setCollectorStatus("error"); setCollectorMessage(error instanceof Error ? error.message : "Recovery failed"); }
      return;
    }
    setIncidents((current) => current.map((incident) => incident.id === id ? { ...incident, status: "resolved", resolvedAt: new Date().toISOString() } : incident)); setServices(demoServices());
  };
  const clear = () => { void clearLocalData(); setEvents(healthyEvents()); setIncidents([]); setServices(demoServices()); setMetrics([]); setInvestigation(undefined); setPrivacyPreview(undefined); };
  const initializeDeviceModel = async () => { setReadiness({ state: "downloading", progress: 0, message: "Starting official Firebase device model initialization…" }); const result = await engine.initializeDeviceModel(setReadiness); setReadiness(result); };
  const changeSource = (next: TelemetrySource) => { setSource(next); setEvents(next === "hosted-replay" ? healthyEvents() : []); setServices(next === "hosted-replay" ? demoServices() : []); setIncidents([]); setCollectorStatus(next === "hosted-replay" ? "idle" : "connecting"); setCollectorMessage(next === "hosted-replay" ? "Hosted replay selected. Local collector is not contacted." : `Connecting to ${settings.collectorUrl}…`); };
  const shared = { services, events, incidents, metrics, source, runScenario };
  return <Layout settings={settings} source={source} collectorStatus={collectorStatus} collectorMessage={collectorMessage} onSourceChange={changeSource}><Routes><Route path="/" element={<OverviewPage {...shared}/>}/><Route path="/monitoring" element={<MonitoringPage {...shared}/>}/><Route path="/incidents" element={<IncidentsPage {...shared}/>}/><Route path="/incidents/:id" element={<IncidentRoute incidents={incidents} events={events} recover={recover}/>}/><Route path="/investigation" element={<IntegratedInvestigationPage incidents={incidents} metrics={metrics} investigation={investigation} investigating={investigating} preview={privacyPreview}/>}/><Route path="/service-map" element={<ServiceMapPage {...shared}/>}/><Route path="/logs" element={<LogsPage {...shared}/>}/><Route path="/reports" element={<ReportsPage {...shared}/>}/><Route path="/analytics" element={<AnalyticsPage {...shared}/>}/><Route path="/settings" element={<IntegratedSettingsPage settings={settings} readiness={readiness} initialize={initializeDeviceModel} change={setSettings} clear={clear}/>}/><Route path="*" element={<Navigate to="/" replace/>}/></Routes></Layout>;
}

function IncidentRoute({ incidents, events, recover }: { incidents: Incident[]; events: TelemetryEvent[]; recover: (id: string) => void }) { const { id } = useParams(); return <IncidentPage incident={incidents.find((item) => item.id === id)} events={events} onRecover={recover}/>; }
