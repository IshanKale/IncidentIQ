import { Cloud, HardDrive, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import type { ModelReadiness } from "../inference/types";
import type { AppSettings } from "../types";
import { PageHead } from "./shared";

const MODES = [
  { id: "hybrid", icon: Sparkles, title: "Hybrid", copy: "Prefer Gemini Nano; sanitized cloud fallback once consent is on." },
  { id: "private", icon: HardDrive, title: "Private", copy: "Device only. Deterministic analysis continues if the model is unavailable." },
  { id: "cloud", icon: Cloud, title: "Cloud", copy: "Firebase cloud inference on sanitized input. Requires consent." }
] as const;

interface SettingsPageProps {
  settings: AppSettings;
  readiness: ModelReadiness;
  pendingCount: number;
  initialize: () => Promise<void>;
  change: (settings: AppSettings) => void;
  clear: () => void;
}

export function SettingsPage({ settings, readiness, pendingCount, initialize, change, clear }: SettingsPageProps) {
  const [collectorUrl, setCollectorUrl] = useState(settings.collectorUrl);
  const [confirmClear, setConfirmClear] = useState(false);
  const urlError = collectorUrlError(collectorUrl);

  useEffect(() => setCollectorUrl(settings.collectorUrl), [settings.collectorUrl]);
  useEffect(() => {
    if (!confirmClear) return;
    const timer = setTimeout(() => setConfirmClear(false), 5_000);
    return () => clearTimeout(timer);
  }, [confirmClear]);

  return (
    <>
      <PageHead eyebrow="Local policy" title="Settings" copy="Control what leaves this browser and how long local data remains." />
      <div className="settings-grid">
        <section className="panel">
          <div className="panel-head">
            <div>
              <span>Inference routing</span>
              <h2>Execution mode</h2>
            </div>
          </div>
          <div className="mode-options" role="radiogroup" aria-label="Execution mode">
            {MODES.map(({ id, icon: Icon, title, copy }) => (
              <label className={settings.inferenceMode === id ? "selected" : ""} key={id}>
                <input type="radio" name="mode" value={id} checked={settings.inferenceMode === id} onChange={() => change({ ...settings, inferenceMode: id })} />
                <Icon size={18} />
                <span>
                  <strong>{title}</strong>
                  <small>{copy}</small>
                </span>
              </label>
            ))}
          </div>
          <label className="toggle-row">
            <span>
              <strong>Cloud consent</strong>
              <small>Only sanitized input can use Firebase cloud inference.</small>
            </span>
            <input type="checkbox" checked={settings.cloudConsent} onChange={(event) => change({ ...settings, cloudConsent: event.target.checked })} />
          </label>
          <label className={`toggle-row survival-toggle ${settings.outageSurvivalMode ? "active" : ""}`}>
            <span>
              <strong>Outage Survival Mode</strong>
              <small>Force local-only analysis and queue bounded cloud enhancement. {pendingCount} pending.</small>
            </span>
            <input type="checkbox" checked={settings.outageSurvivalMode} onChange={(event) => change({ ...settings, outageSurvivalMode: event.target.checked })} />
          </label>
          {settings.inferenceMode === "cloud" && !settings.cloudConsent && (
            <p className="inline-status error">Cloud mode needs consent; investigations use deterministic analysis until it is on.</p>
          )}
        </section>
        <section className="panel">
          <div className="panel-head">
            <div>
              <span>Gemini Nano 4</span>
              <h2>On-device model</h2>
            </div>
            <span className="model-state">{readiness.state}</span>
          </div>
          <p className="panel-copy">{readiness.message}</p>
          {readiness.state === "downloading" && <progress max={1} value={readiness.progress} aria-label="Model download progress" />}
          <p className="hint">Requires Chrome Desktop 139+ and supported hardware. Chrome only downloads the model after a click.</p>
          <button className="primary-button" disabled={readiness.state === "downloading"} onClick={() => void initialize()}>
            <HardDrive size={15} />
            Initialize local model
          </button>
        </section>
        <section className="panel">
          <div className="panel-head">
            <div>
              <span>Connection</span>
              <h2>Telemetry collector</h2>
            </div>
          </div>
          <label className="field">
            <span>Collector URL</span>
            <input
              value={collectorUrl}
              aria-invalid={Boolean(urlError)}
              onChange={(event) => setCollectorUrl(event.target.value)}
              onBlur={() => !urlError && collectorUrl !== settings.collectorUrl && change({ ...settings, collectorUrl })}
            />
          </label>
          <p className={urlError ? "inline-status error" : "hint"}>{urlError ?? "Saved when the field loses focus. Hosted deployments use replay mode."}</p>
        </section>
        <section className="panel danger-zone">
          <div className="panel-head">
            <div>
              <span>Local privacy</span>
              <h2>Retention and deletion</h2>
            </div>
          </div>
          <label className="field">
            <span>Telemetry retention</span>
            <select value={settings.retentionDays} onChange={(event) => change({ ...settings, retentionDays: Number(event.target.value) })}>
              <option value={1}>1 day</option>
              <option value={7}>7 days</option>
              <option value={30}>30 days</option>
            </select>
          </label>
          <button
            className="danger-button"
            onClick={() => {
              if (!confirmClear) return setConfirmClear(true);
              setConfirmClear(false);
              clear();
            }}
          >
            {confirmClear ? "Click again to delete local incidents and telemetry" : "Clear incident and telemetry data"}
          </button>
        </section>
      </div>
    </>
  );
}

function collectorUrlError(value: string): string | undefined {
  try {
    const url = new URL(value);
    return /^https?:$/u.test(url.protocol) ? undefined : "Use an http:// or https:// URL.";
  } catch {
    return "Enter a full URL, for example http://localhost:8787.";
  }
}
