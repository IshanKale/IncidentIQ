import { useEffect, useMemo, useState } from "react";
import { Navigate, Route, Routes, useParams } from "react-router-dom";
import type { Incident, TelemetryEvent } from "@incidentiq/contracts";
import { DeterministicPrivacyFirewall } from "@incidentiq/privacy";
import { InvestigationOrchestrator } from "./agents/orchestrator";
import { HybridInferenceEngine } from "./inference/engine";
import type { ModelReadiness } from "./inference/types";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Layout } from "./components/Layout";
import { Notice, type NoticeMessage } from "./components/Notice";
import { buildScenario, type DemoScenario } from "./data/demo";
import { AnalyticsPage, IncidentPage, IncidentsPage, LogsPage, MonitoringPage, OverviewPage, ReportsPage, ServiceMapPage } from "./pages/Pages";
import { IntegratedInvestigationPage, IntegratedSettingsPage } from "./pages/IntegratedPages";
import { COLLECTOR_TOKEN } from "./config/collector";
import { recoveryTarget } from "./recovery/target";
import { executeCollectorRecovery } from "./services/collector";
import { useCollectorFeed } from "./state/collectorFeed";
import { useAutoInvestigation, useInvestigations, withHypotheses } from "./state/investigations";
import { useReplay } from "./state/replay";
import { useSettings } from "./state/settings";
import { clearLocalData, loadHistory } from "./storage/db";
import type { TelemetrySource } from "./types";

export function App() {
  const firewall = useMemo(() => new DeterministicPrivacyFirewall(), []);
  const engine = useMemo(() => new HybridInferenceEngine(firewall), [firewall]);
  const orchestrator = useMemo(() => new InvestigationOrchestrator(engine), [engine]);

  const [settings, setSettings] = useSettings();
  const [source, setSource] = useState<TelemetrySource>("hosted-replay");
  const [readiness, setReadiness] = useState<ModelReadiness>(() => engine.getReadiness());
  const [notice, setNotice] = useState<NoticeMessage>();

  const replay = useReplay();
  const feed = useCollectorFeed(source === "connected", settings.collectorUrl, COLLECTOR_TOKEN);
  const investigations = useInvestigations(orchestrator, firewall, settings);
  const live = source === "connected" ? feed : replay;
  const incidents = useMemo(() => withHypotheses(live.incidents, investigations.results), [live.incidents, investigations.results]);

  useAutoInvestigation(source === "connected", feed.incidents, feed.events, investigations.run);

  const { restore: restoreReplay } = replay;
  const { restore: restoreInvestigations } = investigations;
  useEffect(() => {
    let cancelled = false;
    loadHistory("hosted-replay")
      .then((history) => {
        if (cancelled) return;
        restoreReplay(history);
        restoreInvestigations(history.investigations, history.metrics);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [restoreInvestigations, restoreReplay]);

  const runScenario = (scenario: DemoScenario) => {
    if (source !== "hosted-replay") return;
    const result = buildScenario(scenario);
    replay.add(result);
    void investigations.run(result.incident, result.events);
  };

  const recover = async (id: string) => {
    const incident = incidents.find((item) => item.id === id);
    if (!incident) return;
    if (source === "hosted-replay") {
      replay.resolve(id);
      setNotice({ tone: "success", text: "Sandbox recovery recorded for the replay incident." });
      return;
    }
    const target = recoveryTarget(incident);
    if (!target) {
      setNotice({ tone: "error", text: "No allowlisted recovery target exists for this incident." });
      return;
    }
    try {
      await executeCollectorRecovery(settings.collectorUrl, COLLECTOR_TOKEN, { incidentId: id, type: "restore-service", target });
      setNotice({ tone: "success", text: `Approved restore-service on ${target} succeeded.` });
    } catch (error) {
      setNotice({ tone: "error", text: error instanceof Error ? error.message : "Recovery failed." });
    }
  };

  const clear = () => {
    void clearLocalData().catch(() => undefined);
    replay.clear();
    investigations.clear();
  };

  const initializeDeviceModel = async () => {
    setReadiness({ state: "downloading", progress: 0, message: "Starting official Firebase device model initialization…" });
    setReadiness(await engine.initializeDeviceModel(setReadiness));
  };

  const shared = { services: live.services, events: live.events, incidents, metrics: investigations.metrics, source, runScenario };
  return (
    <Layout
      settings={settings}
      source={source}
      collectorStatus={source === "connected" ? feed.status : "idle"}
      collectorMessage={source === "connected" ? feed.message : "Hosted replay selected. Local collector is not contacted."}
      onSourceChange={setSource}
    >
      <Notice notice={notice} onDismiss={() => setNotice(undefined)} />
      <ErrorBoundary key={source}>
        <Routes>
          <Route path="/" element={<OverviewPage {...shared} />} />
          <Route path="/monitoring" element={<MonitoringPage {...shared} />} />
          <Route path="/incidents" element={<IncidentsPage {...shared} />} />
          <Route path="/incidents/:id" element={<IncidentRoute incidents={incidents} events={live.events} recover={recover} />} />
          <Route
            path="/investigation"
            element={
              <IntegratedInvestigationPage
                incidents={incidents}
                metrics={investigations.metrics}
                investigation={investigations.investigation}
                investigating={investigations.investigating}
                preview={investigations.preview}
              />
            }
          />
          <Route path="/service-map" element={<ServiceMapPage {...shared} />} />
          <Route path="/logs" element={<LogsPage {...shared} />} />
          <Route path="/reports" element={<ReportsPage {...shared} />} />
          <Route path="/analytics" element={<AnalyticsPage {...shared} />} />
          <Route
            path="/settings"
            element={<IntegratedSettingsPage settings={settings} readiness={readiness} initialize={initializeDeviceModel} change={setSettings} clear={clear} />}
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </ErrorBoundary>
    </Layout>
  );
}

function IncidentRoute({ incidents, events, recover }: { incidents: Incident[]; events: TelemetryEvent[]; recover: (id: string) => void }) {
  const { id } = useParams();
  return <IncidentPage incident={incidents.find((item) => item.id === id)} events={events} onRecover={recover} />;
}
