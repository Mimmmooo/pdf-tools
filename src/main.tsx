import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import ErrorBoundary from "./components/ErrorBoundary";
import { applyPreferences } from "./hooks/useTheme";
import { currentSystem } from "./lib/changelog";
import { installGlobalErrorLogging } from "./lib/log";
import { startKeeping } from "./lib/work/keeper";
import "pdfjs-dist/web/pdf_viewer.css";
import "./styles.css";

installGlobalErrorLogging();
// Macs draw dropdowns in the theme's colours by themselves; see "Dropdowns" in styles.css.
document.documentElement.classList.toggle("mac", currentSystem() === "macOS");
// Before the first render, so the window never flashes in another theme.
applyPreferences();
startKeeping();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
