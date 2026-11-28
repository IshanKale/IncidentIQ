import { Component, type ErrorInfo, type ReactNode } from "react";
import { clearLocalData } from "../storage/db";
import "../styles/feedback.css";

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | undefined;
}

/**
 * Keeps one broken view from blanking the whole app. Clearing local data is
 * offered because a corrupted IndexedDB record is the most likely cause that
 * survives a reload.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: undefined };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("IncidentIQ view crashed", error, info.componentStack);
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div className="crash-panel" role="alert">
        <strong>This view stopped working.</strong>
        <p>{this.state.error.message}</p>
        <div>
          <button className="secondary-button" onClick={() => window.location.reload()}>
            Reload
          </button>
          <button className="danger-button" onClick={() => void clearLocalData().finally(() => window.location.reload())}>
            Clear local data and reload
          </button>
        </div>
      </div>
    );
  }
}
