import { useState } from "react";
import { HealthPill, ServiceMap } from "../components/ServiceMap";
import { PageHead, type SharedProps } from "./shared";

export function ServiceMapPage({ services }: SharedProps) {
  const [selected, setSelected] = useState<string>();
  const service = services.find((item) => item.id === selected);
  return (
    <>
      <PageHead
        eyebrow="Observed topology"
        title="Service map"
        copy="Dependencies come from configured metadata and trace relationships, never unlabeled model invention."
      />
      <article className="panel map-panel">
        <ServiceMap services={services} selected={selected} onSelect={setSelected} />
        {service && (
          <div className="node-detail">
            <div>
              <strong>{service.name}</strong>
              <HealthPill health={service.health} />
            </div>
            <p>Depends on: {service.dependencies.join(", ") || "none"}</p>
            <small>
              {service.health === "unknown" ? "Inferred from callers; reports no telemetry." : `Last observed ${new Date(service.lastSeen).toLocaleString()}`}
            </small>
          </div>
        )}
      </article>
    </>
  );
}
