import { Activity, CircleDot, Database, Gauge, Network, Play, Radio, Server, TimerReset, Zap } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { EventTable } from "../components/EventTable";
import { MetricCard } from "../components/MetricCard";
import { ServiceMap } from "../components/ServiceMap";
import { useWorkspace } from "../components/workspace";
import { injectScenario, SANDBOX_SCENARIOS, type SandboxScenario } from "../services/scenarios";
import { PageHead, type SharedProps } from "./shared";

export function OverviewPage(props: SharedProps) {
  const degraded = props.services.filter((service) => service.health === "degraded" || service.health === "down").length;
  const open = props.incidents.filter((incident) => incident.status !== "resolved");
  const current = open.at(-1);

  return (
    <>
      <PageHead
        eyebrow="Operational intelligence"
        title="Infrastructure, understood."
        copy="Deterministic detection stays available. Hybrid AI adds evidence-backed reasoning when authorized."
        action={
          <span className="mode-label">
            <Radio size={14} />
            {props.source === "connected" ? "Connected monitoring" : "Hosted demonstration"}
          </span>
        }
      />
      <section className="metric-grid">
        <MetricCard label="Monitored services" value={props.services.length} detail={`${props.services.length - degraded} not degraded`} icon={Server} />
        <MetricCard
          label="Degraded services"
          value={degraded}
          detail={degraded ? "Needs attention" : "All systems nominal"}
          icon={Activity}
          tone={degraded ? "warning" : "success"}
        />
        <MetricCard label="Active incidents" value={open.length} detail="Deterministically grouped" icon={CircleDot} tone={open.length ? "danger" : "default"} />
        <MetricCard
          label="Error events"
          value={props.events.filter((event) => event.severity === "error" || event.severity === "critical").length}
          detail={props.source === "connected" ? "Collector buffer" : "Current replay session"}
          icon={Gauge}
        />
      </section>
      <section className="dashboard-grid">
        <article className="panel span-2">
          <div className="panel-head">
            <div>
              <span>Service topology</span>
              <h2>Live dependency state</h2>
            </div>
            <Link to="/service-map">Explore map</Link>
          </div>
          <ServiceMap services={props.services} compact />
        </article>
        {props.source === "hosted-replay" ? <ReplayControls runScenario={props.runScenario} /> : <SandboxControls />}
        {current && (
          <article className="panel span-2 critical-panel">
            <div className="panel-head">
              <div>
                <span>Current incident</span>
                <h2>{current.title}</h2>
              </div>
              <span className={`severity ${current.severity}`}>{current.severity}</span>
            </div>
            <div className="incident-summary">
              <div>
                <small>Probable origin</small>
                <strong>{current.hypotheses[0]?.affectedService ?? "Investigating"}</strong>
              </div>
              <div>
                <small>Affected services</small>
                <strong>{current.affectedServices.length}</strong>
              </div>
              <div>
                <small>Evidence items</small>
                <strong>{current.evidence.length}</strong>
              </div>
              <div>
                <small>Status</small>
                <strong>{current.status}</strong>
              </div>
            </div>
            <Link className="primary-button" to={`/incidents/${current.id}`}>
              Open investigation
            </Link>
          </article>
        )}
        <article className="panel">
          <div className="panel-head">
            <div>
              <span>Telemetry</span>
              <h2>Recent events</h2>
            </div>
            <Link to="/logs">View logs</Link>
          </div>
          <EventTable events={props.events} source={props.source} />
        </article>
      </section>
    </>
  );
}

function ReplayControls({ runScenario }: Pick<SharedProps, "runScenario">) {
  const scenarios = [
    { id: "database", icon: Database, title: "Database outage", detail: "Cascading persistence failures" },
    { id: "payment", icon: TimerReset, title: "Payment latency", detail: "Timeout and downstream degradation" },
    { id: "network", icon: Network, title: "Dependency failure", detail: "DNS resolution interruption" }
  ] as const;
  return (
    <article className="panel">
      <div className="panel-head">
        <div>
          <span>Demo controls</span>
          <h2>Inject a failure</h2>
        </div>
      </div>
      <p className="panel-copy">Each scenario emits structured synthetic telemetry. Known answers are not passed to AI.</p>
      <div className="scenario-list">
        {scenarios.map(({ id, icon: Icon, title, detail }) => (
          <button key={id} onClick={() => runScenario(id)}>
            <Icon size={17} />
            <span>
              <strong>{title}</strong>
              <small>{detail}</small>
            </span>
            <Play size={14} />
          </button>
        ))}
      </div>
    </article>
  );
}

/** Injects real failures into the Docker sandbox through the collector's scenario endpoint. */
function SandboxControls() {
  const { settings } = useWorkspace();
  const [state, setState] = useState<{ pending?: SandboxScenario; message?: string; error?: boolean }>({});

  const inject = async (scenario: SandboxScenario) => {
    setState({ pending: scenario });
    try {
      await injectScenario(settings.collectorUrl, scenario);
      setState({ message: `Injected ${scenario}. Failures appear as the demo services handle traffic.` });
    } catch (error) {
      setState({ message: error instanceof Error ? error.message : "Injection failed.", error: true });
    }
  };

  return (
    <article className="panel">
      <div className="panel-head">
        <div>
          <span>Docker sandbox</span>
          <h2>Inject a real failure</h2>
        </div>
      </div>
      <p className="panel-copy">The scenario controller changes demo service behavior. The cause is never sent to the investigation.</p>
      <div className="scenario-list">
        {SANDBOX_SCENARIOS.map(({ id, label, detail }) => (
          <button key={id} onClick={() => void inject(id)} disabled={Boolean(state.pending)}>
            <Zap size={17} />
            <span>
              <strong>{label}</strong>
              <small>{detail}</small>
            </span>
            <Play size={14} />
          </button>
        ))}
      </div>
      {state.message && (
        <p className={`inline-status ${state.error ? "error" : "success"}`} role={state.error ? "alert" : "status"}>
          {state.message}
        </p>
      )}
    </article>
  );
}
