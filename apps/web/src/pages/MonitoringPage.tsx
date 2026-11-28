import { Play, Server } from "lucide-react";
import { EventTable } from "../components/EventTable";
import { HealthPill } from "../components/ServiceMap";
import { PageHead, type SharedProps } from "./shared";

export function MonitoringPage(props: SharedProps) {
  return (
    <>
      <PageHead
        eyebrow="Connected state"
        title="Live monitoring"
        copy="Service health derived from validated events and bounded local buffers."
        action={
          props.source === "hosted-replay" ? (
            <button className="secondary-button" onClick={() => props.runScenario("database")}>
              <Play size={15} />
              Run outage
            </button>
          ) : undefined
        }
      />
      <div className="services-grid">
        {props.services.map((service) => (
          <article className="service-card" key={service.id}>
            <div>
              <span className="service-icon">
                <Server size={17} />
              </span>
              <HealthPill health={service.health} />
            </div>
            <h2>{service.name}</h2>
            <p>{service.dependencies.length ? `Depends on ${service.dependencies.join(", ")}` : "No downstream dependencies"}</p>
            <small>{service.health === "unknown" ? "Reports no telemetry" : `Last event ${new Date(service.lastSeen).toLocaleTimeString()}`}</small>
          </article>
        ))}
        {!props.services.length && (
          <div className="empty-state">
            <strong>No services reported yet</strong>
            <span>Services appear when the collector receives their first event.</span>
          </div>
        )}
      </div>
      <article className="panel top-gap">
        <div className="panel-head">
          <div>
            <span>Incoming stream</span>
            <h2>Validated telemetry</h2>
          </div>
        </div>
        <EventTable events={props.events} source={props.source} />
      </article>
    </>
  );
}
