import type { Service } from "@incidentiq/contracts";

const positions: Record<string, [number, number]> = { gateway: [80, 160], orders: [255, 160], payments: [440, 60], inventory: [440, 160], database: [620, 160] };

export function ServiceMap({ services, compact = false, selected, onSelect }: { services: Service[]; compact?: boolean; selected?: string | undefined; onSelect?: (id: string) => void }) {
  const edges = services.flatMap((service) => service.dependencies.map((dependency) => [service.id, dependency] as const));
  return <div className={`service-map ${compact ? "compact" : ""}`}>
    <svg viewBox="0 0 710 250" role="img" aria-label="Service dependency graph">
      <defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#4b5563"/></marker></defs>
      {edges.map(([from, to]) => { const a = positions[from]; const b = positions[to]; if (!a || !b) return null; return <line key={`${from}-${to}`} x1={a[0] + 52} y1={a[1]} x2={b[0] - 52} y2={b[1]} className="edge" markerEnd="url(#arrow)"/>; })}
      {services.map((service) => { const pos = positions[service.id]; if (!pos) return null; return <g key={service.id} transform={`translate(${pos[0]},${pos[1]})`} className={`service-node ${service.health} ${selected === service.id ? "selected" : ""}`} tabIndex={0} role="button" aria-label={`${service.name}: ${service.health}`} onClick={() => onSelect?.(service.id)} onKeyDown={(event) => event.key === "Enter" && onSelect?.(service.id)}>
        <rect x="-58" y="-27" width="116" height="54" rx="10"/><circle cx="-40" cy="0" r="5"/><text x="-28" y="-3">{service.name}</text><text x="-28" y="13" className="health-label">{service.health}</text>
      </g>; })}
      {!services.length && <text x="355" y="125" textAnchor="middle" className="empty-map">No configured services</text>}
    </svg>
    <span className="map-legend">Configured dependencies · arrows point to dependencies</span>
  </div>;
}

export function HealthPill({ health }: { health: Service["health"] }) { return <span className={`health-pill ${health}`}><span/>{health}</span>; }
