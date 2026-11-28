import { createContext, useContext } from "react";
import type { AppSettings, CollectorStatus, TelemetrySource } from "../types";

export interface Workspace {
  settings: AppSettings;
  source: TelemetrySource;
  collectorStatus: CollectorStatus;
}

export const WorkspaceContext = createContext<Workspace | undefined>(undefined);

/** Settings and connection state for views rendered inside `Layout`. */
export function useWorkspace(): Workspace {
  const workspace = useContext(WorkspaceContext);
  if (!workspace) throw new Error("useWorkspace must be used inside Layout");
  return workspace;
}
