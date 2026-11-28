import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { inferenceModeSchema } from "@incidentiq/contracts";
import { enforceRetention, loadSettings, persistSettings } from "../storage/db";
import type { AppSettings } from "../types";

export const DEFAULT_SETTINGS: AppSettings = {
  inferenceMode: "hybrid",
  cloudConsent: false,
  retentionDays: 7,
  collectorUrl: import.meta.env.VITE_COLLECTOR_URL || "http://localhost:8787",
  theme: "dark"
};

const RETENTION_OPTIONS = new Set([1, 7, 30]);

/** Accepts stored settings field by field, so one bad or missing value does not discard the rest. */
export function normalizeSettings(saved: Partial<AppSettings> | undefined): AppSettings {
  if (!saved || typeof saved !== "object") return DEFAULT_SETTINGS;
  const mode = inferenceModeSchema.safeParse(saved.inferenceMode);
  return {
    inferenceMode: mode.success ? mode.data : DEFAULT_SETTINGS.inferenceMode,
    cloudConsent: saved.cloudConsent === true,
    retentionDays: typeof saved.retentionDays === "number" && RETENTION_OPTIONS.has(saved.retentionDays) ? saved.retentionDays : DEFAULT_SETTINGS.retentionDays,
    collectorUrl: typeof saved.collectorUrl === "string" && saved.collectorUrl ? saved.collectorUrl : DEFAULT_SETTINGS.collectorUrl,
    theme: saved.theme === "light" ? "light" : "dark"
  };
}

/**
 * Settings backed by IndexedDB. Nothing is written until the stored value has
 * loaded; before this, the defaults were persisted on mount and could
 * overwrite a saved choice such as cloud consent.
 */
export function useSettings(): [AppSettings, Dispatch<SetStateAction<AppSettings>>] {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadSettings()
      .then((saved) => {
        if (!cancelled && saved) setSettings(normalizeSettings(saved));
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (loaded) void persistSettings(settings).catch(() => undefined);
  }, [loaded, settings]);

  useEffect(() => {
    if (loaded) void enforceRetention(settings.retentionDays).catch(() => undefined);
  }, [loaded, settings.retentionDays]);

  return [settings, setSettings];
}
