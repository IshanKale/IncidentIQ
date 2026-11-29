import {
  Activity,
  BrainCircuit,
  ChartNoAxesCombined,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  FileText,
  LayoutDashboard,
  ListTree,
  Menu,
  Network,
  ScrollText,
  Settings,
  ShieldCheck,
  Wifi,
  WifiOff,
  X
} from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { useOnlineStatus } from "../hooks/useOnlineStatus";
import type { AppSettings, CollectorStatus, TelemetrySource } from "../types";
import { WorkspaceContext } from "./workspace";

const nav = [
  ["/", "Overview", LayoutDashboard],
  ["/monitoring", "Live Monitoring", Activity],
  ["/incidents", "Incidents", CircleDot],
  ["/investigation", "AI Investigation", BrainCircuit],
  ["/service-map", "Service Map", Network],
  ["/logs", "Live Logs", ScrollText],
  ["/reports", "Reports", FileText],
  ["/analytics", "Analytics", ChartNoAxesCombined],
  ["/settings", "Settings", Settings]
] as const;

interface LayoutProps {
  children: ReactNode;
  settings: AppSettings;
  source: TelemetrySource;
  collectorStatus: CollectorStatus;
  collectorMessage: string;
  onSourceChange: (source: TelemetrySource) => void;
}

export function Layout({ children, settings, source, collectorStatus, collectorMessage, onSourceChange }: LayoutProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const online = useOnlineStatus();
  const workspace = useMemo(() => ({ settings, source, collectorStatus }), [collectorStatus, settings, source]);

  return (
    <WorkspaceContext.Provider value={workspace}>
      <div className={`app-shell ${collapsed ? "sidebar-collapsed" : ""}`} data-source={source}>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <aside className={`sidebar ${mobileOpen ? "mobile-open" : ""}`} aria-label="Primary navigation">
          <div className="brand">
            <img className="brand-mark" src="/incidentiq-logo.png" alt="IncidentIQ" />
            {!collapsed && (
              <span>
                IncidentIQ<small>Hybrid SRE</small>
              </span>
            )}
            <button className="icon-button mobile-close" onClick={() => setMobileOpen(false)} aria-label="Close navigation">
              <X size={18} />
            </button>
          </div>
          <nav>
            {nav.map(([path, label, Icon]) => (
              <NavLink key={path} to={path} end={path === "/"} onClick={() => setMobileOpen(false)} title={label}>
                <Icon size={18} />
                {!collapsed && <span>{label}</span>}
              </NavLink>
            ))}
          </nav>
          <div className="sidebar-foot">
            <button className="collapse-button" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
              {collapsed ? (
                <ChevronRight size={17} />
              ) : (
                <>
                  <ChevronLeft size={17} />
                  <span>Collapse</span>
                </>
              )}
            </button>
          </div>
        </aside>
        <section className="workspace">
          <header className="topbar">
            <button className="icon-button mobile-menu" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
              <Menu size={19} />
            </button>
            <div className="environment">
              <span className="status-dot healthy" />
              Demo workspace <span className="muted">/ production-sim</span>
            </div>
            <div className="top-status">
              <label className={`source-badge ${collectorStatus}`} title={collectorMessage}>
                <ListTree size={14} />
                <select aria-label="Telemetry source" value={source} onChange={(event) => onSourceChange(event.target.value as TelemetrySource)}>
                  <option value="hosted-replay">Hosted replay</option>
                  <option value="connected">Connected collector</option>
                </select>
              </label>
              {source === "connected" && (
                <span className={`collector-diagnostic ${collectorStatus}`} title={collectorMessage} role="status">
                  <span className="status-dot" />
                  {collectorStatus === "connected" ? "live" : collectorStatus}
                </span>
              )}
              {settings.outageSurvivalMode && (
                <span className="survival-status"><ShieldCheck size={15} />Outage survival</span>
              )}
              <span className={online ? "online" : "offline"} role="status">
                {online ? <Wifi size={15} /> : <WifiOff size={15} />}
                {online ? "Online" : "Offline"}
              </span>
              <span>
                <BrainCircuit size={15} />
                {settings.inferenceMode}
              </span>
              <span>
                <ShieldCheck size={15} />
                {settings.cloudConsent ? "Sanitized cloud allowed" : "Device private"}
              </span>
            </div>
          </header>
          {source === "connected" && collectorStatus !== "connected" && (
            <p className={`collector-banner ${collectorStatus}`} role="status">
              {collectorMessage}
            </p>
          )}
          <main id="main">{children}</main>
        </section>
      </div>
    </WorkspaceContext.Provider>
  );
}
