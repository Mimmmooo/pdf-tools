import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import ErrorBoundary from "./components/ErrorBoundary";
import { applyPreferences } from "./hooks/useTheme";
import { installGlobalErrorLogging } from "./lib/log";
import "pdfjs-dist/web/pdf_viewer.css";
import "./styles.css";

installGlobalErrorLogging();
// Before the first render, so the window never flashes in another theme.
applyPreferences();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
