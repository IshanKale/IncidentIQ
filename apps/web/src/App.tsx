import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Navigate, Route, Routes, useParams } from "react-router-dom";
import type { Incident, InferenceMetric, Service, TelemetryEvent } from "@incidentiq/contracts";
import { DeterministicPrivacyFirewall } from "@incidentiq/privacy";
import { InvestigationOrchestrator, type InvestigationProgress } from "./agents/orchestrator";
import { HybridInferenceEngine } from "./inference/engine";
import { MAX_PENDING_ATTEMPTS, nextResumableInvestigation, upsertPendingInvestigation } from "./inference/pending";
import type { InvestigationResult, ModelReadiness } from "./inference/types";
import { Layout } from "./components/Layout";
import { buildScenario, demoServices, healthyEvents, type DemoScenario } from "./data/demo";
import { AnalyticsPage, IncidentPage, IncidentsPage, LogsPage, MonitoringPage, OverviewPage, ReportsPage, ServiceMapPage } from "./pages/Pages";
import { IntegratedInvestigationPage, IntegratedSettingsPage } from "./pages/IntegratedPages";
import {
  clearLocalData,
  enforceRetention,
  loadLocalState,
  persistCollectorSnapshot,
  persistIncident,
  persistInvestigation,
  persistPendingInvestigation,
  persistSettings,
  removePendingInvestigation
} from "./storage/db";
import { applyInvestigationResult, mergeCollectorIncidents, mergeMetrics, shouldQueueInvestigation } from "./storage/state";
import { executeCollectorRecovery, fetchCollectorSnapshot } from "./services/collector";
import type { AppSettings, CollectorStatus, PendingInvestigation, TelemetrySource } from "./types";

const defaultSettings: AppSettings = {
  inferenceMode: "hybrid",
  cloudConsent: false,
  retentionDays: 7,
  collectorUrl: "http://localhost:8787",
  theme: "dark",
  outageSurvivalMode: false
};

export function App() {
  const firewall = useMemo(() => new DeterministicPrivacyFirewall(), []);
  const engine = useMemo(() => new HybridInferenceEngine(firewall), [firewall]);
  const orchestrator = useMemo(() => new InvestigationOrchestrator(engine), [engine]);
  const [services, setServices] = useState<Service[]>(demoServices);
  const [events, setEvents] = useState<TelemetryEvent[]>(healthyEvents);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [metrics, setMetrics] = useState<InferenceMetric[]>([]);
  const [settings, setSettings] = useState<AppSettings>(defaultSettings);
  const [investigation, setInvestigation] = useState<InvestigationResult>();
  const [investigationProgress, setInvestigationProgress] = useState<InvestigationProgress>();
  const [activeInvestigationCount, setActiveInvestigationCount] = useState(0);
  const [readiness, setReadiness] = useState<ModelReadiness>(engine.getReadiness());
  const [privacyPreview, setPrivacyPreview] = useState<{ original: string; sanitized: string; redactedCount: number; safeForCloud: boolean }>();
  const [source, setSource] = useState<TelemetrySource>("hosted-replay");
  const [collectorStatus, setCollectorStatus] = useState<CollectorStatus>("idle");
  const [collectorMessage, setCollectorMessage] = useState("Hosted replay selected. Local collector is not contacted.");
  const [pending, setPending] = useState<PendingInvestigation[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [networkRevision, setNetworkRevision] = useState(0);
  const investigatedIds = useRef(new Set<string>());
  const activeInvestigationIds = useRef(new Set<string>());
  const displayedInvestigationId = useRef<string | undefined>(undefined);
  const lifecycleVersion = useRef(0);
  const resumeInProgress = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void loadLocalState().then((stored) => {
      if (cancelled) return;
      if (stored.events.length) setEvents(stored.events);
      if (stored.incidents.length) setIncidents(stored.incidents);
      if (stored.metrics.length) setMetrics(stored.metrics);
      if (stored.investigations.length) {
        setInvestigation(stored.investigations.at(-1)?.result);
        stored.investigations.forEach((item) => investigatedIds.current.add(item.incidentId));
      }
      setPending(stored.pending);
      if (stored.settings) setSettings({ ...defaultSettings, ...stored.settings });
      setHydrated(true);
    }).catch(() => setHydrated(true));
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    void persistSettings(settings).catch(() => undefined);
    void enforceRetention(settings.retentionDays).catch(() => undefined);
  }, [hydrated, settings]);

  useEffect(() => {
    const update = () => setNetworkRevision((revision) => revision + 1);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);

  const runInvestigation = useCallback(async (
    incident: Incident,
    incidentEvents: TelemetryEvent[],
    makeVisible: boolean,
    previousAttempts = 0
  ) => {
    if (activeInvestigationIds.current.has(incident.id)) return;
    const version = lifecycleVersion.current;
    activeInvestigationIds.current.add(incident.id);
    setActiveInvestigationCount(activeInvestigationIds.current.size);
    if (makeVisible) {
      displayedInvestigationId.current = incident.id;
      setInvestigation(undefined);
      setInvestigationProgress(undefined);
      setPrivacyPreview(firewall.preview(incidentEvents.map((event) => event.message).join("\n")));
    }
    await persistIncident(incident, incidentEvents).catch(() => undefined);
    try {
      const runtimeMode = settings.outageSurvivalMode ? "private" : settings.inferenceMode;
      const runtimeConsent = settings.outageSurvivalMode ? false : settings.cloudConsent;
      const outcome = await orchestrator.investigate({
        incident,
        events: incidentEvents,
        mode: runtimeMode,
        cloudConsent: runtimeConsent
      }, (progress) => {
        if (displayedInvestigationId.current === incident.id) setInvestigationProgress(progress);
      });
      if (version !== lifecycleVersion.current) return;

      setMetrics((current) => mergeMetrics(current, outcome.metrics));
      void persistInvestigation(outcome).catch(() => undefined);
      let persistedIncident = applyInvestigationResult(incident, outcome);
      setIncidents((current) => current.map((item) => {
        if (item.id !== incident.id) return item;
        persistedIncident = applyInvestigationResult(item, outcome);
        return persistedIncident;
      }));
      void persistIncident(persistedIncident, incidentEvents).catch(() => undefined);

      const shouldQueue = shouldQueueInvestigation(outcome, settings) && previousAttempts + 1 < MAX_PENDING_ATTEMPTS;
      if (shouldQueue) {
        const queued: PendingInvestigation = {
          incident: persistedIncident,
          events: incidentEvents.slice(-2_000),
          queuedAt: new Date().toISOString(),
          attempts: previousAttempts + 1,
          requiresCloudConsent: settings.outageSurvivalMode || settings.inferenceMode === "cloud" || !settings.cloudConsent
        };
        setPending((current) => upsertPendingInvestigation(current, queued));
        void persistPendingInvestigation(queued).catch(() => undefined);
      } else {
        setPending((current) => current.filter((item) => item.incident.id !== incident.id));
        void removePendingInvestigation(incident.id).catch(() => undefined);
      }

      if (displayedInvestigationId.current === incident.id) setInvestigation(outcome);
    } finally {
      activeInvestigationIds.current.delete(incident.id);
      setActiveInvestigationCount(activeInvestigationIds.current.size);
    }
  }, [firewall, orchestrator, settings]);

  useEffect(() => {
    if (source !== "connected") return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      setCollectorStatus((status) => status === "connected" ? status : "connecting");
      try {
        const snapshot = await fetchCollectorSnapshot(settings.collectorUrl, import.meta.env.VITE_COLLECTOR_TOKEN ?? "", controller.signal);
        if (controller.signal.aborted) return;
        const snapshotEvents = snapshot.events.slice(-2_000);
        setEvents(snapshotEvents);
        setServices(snapshot.services);
        setIncidents((current) => {
          const merged = mergeCollectorIncidents(current, snapshot.incidents);
          void persistCollectorSnapshot(merged, snapshotEvents).catch(() => undefined);
          return merged;
        });
        setCollectorStatus("connected");
        setCollectorMessage(`Connected to ${settings.collectorUrl}. ${snapshot.events.length} buffered events.`);
      } catch (error) {
        if (controller.signal.aborted) return;
        setCollectorStatus("error");
        setCollectorMessage(error instanceof Error ? error.message : "Collector connection failed");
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
    void runInvestigation(incident, incidentEvents, true);
  }, [events, incidents, runInvestigation, source]);

  useEffect(() => {
    void networkRevision;
    if (!hydrated || !navigator.onLine || settings.outageSurvivalMode || settings.inferenceMode === "private" || resumeInProgress.current) return;
    const queued = nextResumableInvestigation(pending, { online: navigator.onLine, ...settings });
    if (!queued) return;
    resumeInProgress.current = true;
    void runInvestigation(queued.incident, queued.events, true, queued.attempts).finally(() => { resumeInProgress.current = false; });
  }, [hydrated, networkRevision, pending, runInvestigation, settings.cloudConsent, settings.inferenceMode, settings.outageSurvivalMode]);

  const runScenario = (scenario: DemoScenario) => {
    if (source !== "hosted-replay") return;
    const result = buildScenario(scenario);
    setServices(result.services);
    setEvents((current) => [...current, ...result.events].slice(-2_000));
    setIncidents((current) => [...current.filter((incident) => incident.id !== result.incident.id), result.incident].slice(-100));
    investigatedIds.current.add(result.incident.id);
    void runInvestigation(result.incident, result.events, true);
  };

  const recover = async (id: string) => {
    if (source === "connected") {
      const incident = incidents.find((item) => item.id === id);
      const allowedTargets = ["database", "payments", "inventory", "orders"];
      const evidenceText = incident?.evidence.map((item) => item.summary.toLowerCase()).join(" ") ?? "";
      const target = incident?.hypotheses[0]?.affectedService ?? allowedTargets.find((candidate) => evidenceText.includes(candidate)) ?? incident?.affectedServices.find((service) => allowedTargets.includes(service));
      if (!target || !allowedTargets.includes(target)) {
        setCollectorStatus("error");
        setCollectorMessage("No allowlisted recovery target exists for this incident.");
        return;
      }
      try {
        const execution = await executeCollectorRecovery(settings.collectorUrl, import.meta.env.VITE_COLLECTOR_TOKEN ?? "", { incidentId: id, type: "restore-service", target });
        setCollectorMessage(execution.result === "succeeded"
          ? `Recovery verified for ${target}: ${execution.verification.passedChecks}/${execution.verification.requiredChecks} sustained checks passed.`
          : `Recovery ${execution.result} for ${target}: ${execution.verification.passedChecks}/${execution.verification.requiredChecks} checks passed.`);
      } catch (error) {
        setCollectorStatus("error");
        setCollectorMessage(error instanceof Error ? error.message : "Recovery failed");
      }
      return;
    }
    const resolvedAt = new Date().toISOString();
    const resolved = incidents.find((incident) => incident.id === id);
    if (resolved) void persistIncident({ ...resolved, status: "resolved", resolvedAt }, events.filter((event) => resolved.eventIds.includes(event.id))).catch(() => undefined);
    setIncidents((current) => current.map((incident) => incident.id === id ? { ...incident, status: "resolved", resolvedAt } : incident));
    setServices(demoServices());
  };

  const clear = () => {
    lifecycleVersion.current += 1;
    displayedInvestigationId.current = undefined;
    investigatedIds.current.clear();
    void clearLocalData();
    setEvents(healthyEvents());
    setIncidents([]);
    setServices(demoServices());
    setMetrics([]);
    setPending([]);
    setInvestigation(undefined);
    setInvestigationProgress(undefined);
    setPrivacyPreview(undefined);
  };

  const initializeDeviceModel = async () => {
    setReadiness({ state: "downloading", progress: 0, message: "Starting official Firebase device model initialization…" });
    setReadiness(await engine.initializeDeviceModel(setReadiness));
  };

  const changeSource = (next: TelemetrySource) => {
    lifecycleVersion.current += 1;
    displayedInvestigationId.current = undefined;
    setSource(next);
    setEvents(next === "hosted-replay" ? healthyEvents() : []);
    setServices(next === "hosted-replay" ? demoServices() : []);
    setIncidents([]);
    setInvestigation(undefined);
    setInvestigationProgress(undefined);
    setCollectorStatus(next === "hosted-replay" ? "idle" : "connecting");
    setCollectorMessage(next === "hosted-replay" ? "Hosted replay selected. Local collector is not contacted." : `Connecting to ${settings.collectorUrl}…`);
  };

  const shared = { services, events, incidents, metrics, source, runScenario };
  return <Layout settings={settings} source={source} collectorStatus={collectorStatus} collectorMessage={collectorMessage} onSourceChange={changeSource}><Routes><Route path="/" element={<OverviewPage {...shared}/>}/><Route path="/monitoring" element={<MonitoringPage {...shared}/>}/><Route path="/incidents" element={<IncidentsPage {...shared}/>}/><Route path="/incidents/:id" element={<IncidentRoute incidents={incidents} events={events} recover={recover}/>}/><Route path="/investigation" element={<IntegratedInvestigationPage incidents={incidents} metrics={metrics} investigation={investigation} progress={investigationProgress} investigating={activeInvestigationCount > 0} preview={privacyPreview}/>}/><Route path="/service-map" element={<ServiceMapPage {...shared}/>}/><Route path="/logs" element={<LogsPage {...shared}/>}/><Route path="/reports" element={<ReportsPage {...shared}/>}/><Route path="/analytics" element={<AnalyticsPage {...shared}/>}/><Route path="/settings" element={<IntegratedSettingsPage settings={settings} readiness={readiness} pendingCount={pending.length} initialize={initializeDeviceModel} change={setSettings} clear={clear}/>}/><Route path="*" element={<Navigate to="/" replace/>}/></Routes></Layout>;
}

function IncidentRoute({ incidents, events, recover }: { incidents: Incident[]; events: TelemetryEvent[]; recover: (id: string) => void }) {
  const { id } = useParams();
  return <IncidentPage incident={incidents.find((item) => item.id === id)} events={events} onRecover={recover}/>;
}
