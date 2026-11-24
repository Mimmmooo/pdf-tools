import { Component, type ErrorInfo, type ReactNode } from "react";
import { error as logError } from "@tauri-apps/plugin-log";

type Props = { children: ReactNode };
type State = { hasError: boolean };

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    const details = `UI error: ${error.message}`;
    const componentStack = info.componentStack ?? "";
    void logError(`${details}\n${componentStack}`).catch(() => {
      console.error(details, componentStack);
    });
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="app error-state" role="alert">
          <section>
            <h1>PDF Studio needs to restart this view</h1>
            <p>
              The document view encountered a problem. Your original files have
              not been changed.
            </p>
            <button
              className="retry-button"
              onClick={() => window.location.reload()}
            >
              Reload PDF Studio
            </button>
          </section>
        </main>
      );
    }

    return this.props.children;
  }
}
