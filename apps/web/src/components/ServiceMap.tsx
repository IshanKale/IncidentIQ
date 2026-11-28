import type { Service } from "@incidentiq/contracts";

const COLUMN_WIDTH = 180;
const ROW_HEIGHT = 92;
const NODE_HALF_WIDTH = 58;
const MARGIN_X = 80;
const MARGIN_Y = 60;

export interface NodePosition {
  x: number;
  y: number;
}

/**
 * Places callers left of the services they depend on. A node's column is the
 * longest call chain that reaches it, so in the demo topology the database
 * sits right of payments and inventory even though orders also calls it
 * directly. Nodes in a column are centered vertically.
 */
export function layoutServices(services: readonly Service[]): { positions: Map<string, NodePosition>; width: number; height: number } {
  const known = new Set(services.map((service) => service.id));
  const dependencies = new Map(services.map((service) => [service.id, service.dependencies.filter((id) => known.has(id) && id !== service.id)]));
  const column = new Map<string, number>(services.map((service) => [service.id, 0]));

  // Longest-path layering; the pass limit keeps a dependency cycle from looping forever.
  for (let pass = 0; pass < services.length; pass += 1) {
    let changed = false;
    for (const [id, targets] of dependencies) {
      for (const target of targets) {
        const next = (column.get(id) ?? 0) + 1;
        if (next > (column.get(target) ?? 0) && next < services.length) {
          column.set(target, next);
          changed = true;
        }
      }
    }
    if (!changed) break;
  }

  const columns = new Map<number, string[]>();
  for (const service of services) {
    const index = column.get(service.id) ?? 0;
    columns.set(index, [...(columns.get(index) ?? []), service.id]);
  }
  const rows = Math.max(1, ...[...columns.values()].map((ids) => ids.length));
  const height = Math.max(250, MARGIN_Y * 2 + (rows - 1) * ROW_HEIGHT);
  const positions = new Map<string, NodePosition>();
  for (const [index, ids] of columns) {
    const top = height / 2 - ((ids.length - 1) * ROW_HEIGHT) / 2;
    ids.forEach((id, row) => positions.set(id, { x: MARGIN_X + index * COLUMN_WIDTH, y: top + row * ROW_HEIGHT }));
  }
  const width = Math.max(710, MARGIN_X * 2 + (columns.size - 1) * COLUMN_WIDTH);
  return { positions, width, height };
}

interface ServiceMapProps {
  services: Service[];
  compact?: boolean;
  selected?: string | undefined;
  onSelect?: (id: string) => void;
}

export function ServiceMap({ services, compact = false, selected, onSelect }: ServiceMapProps) {
  const { positions, width, height } = layoutServices(services);
  const edges = services.flatMap((service) => service.dependencies.map((dependency) => [service.id, dependency] as const));

  return (
    <div className={`service-map ${compact ? "compact" : ""}`}>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Service dependency graph">
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="#4b5563" />
          </marker>
        </defs>
        {edges.map(([from, to]) => {
          const a = positions.get(from);
          const b = positions.get(to);
          if (!a || !b) return null;
          return (
            <line
              key={`${from}-${to}`}
              x1={a.x + NODE_HALF_WIDTH}
              y1={a.y}
              x2={b.x - NODE_HALF_WIDTH}
              y2={b.y}
              className="edge"
              markerEnd="url(#arrow)"
            />
          );
        })}
        {services.map((service) => {
          const position = positions.get(service.id);
          if (!position) return null;
          const label = service.name.length > 15 ? `${service.name.slice(0, 14)}…` : service.name;
          return (
            <g
              key={service.id}
              transform={`translate(${position.x},${position.y})`}
              className={`service-node ${service.health} ${selected === service.id ? "selected" : ""}`}
              tabIndex={0}
              role="button"
              aria-label={`${service.name}: ${service.health}`}
              aria-pressed={selected === service.id}
              onClick={() => onSelect?.(service.id)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSelect?.(service.id);
                }
              }}
            >
              <title>{service.name}</title>
              <rect x={-NODE_HALF_WIDTH} y="-27" width={NODE_HALF_WIDTH * 2} height="54" rx="10" />
              <circle cx="-40" cy="0" r="5" />
              <text x="-28" y="-3">
                {label}
              </text>
              <text x="-28" y="13" className="health-label">
                {service.health}
              </text>
            </g>
          );
        })}
        {!services.length && (
          <text x={width / 2} y={height / 2} textAnchor="middle" className="empty-map">
            No services reported yet
          </text>
        )}
      </svg>
      <span className="map-legend">Observed dependencies · arrows point to dependencies · grey nodes report no telemetry</span>
    </div>
  );
}

export function HealthPill({ health }: { health: Service["health"] }) {
  return (
    <span className={`health-pill ${health}`}>
      <span />
      {health}
    </span>
  );
}
