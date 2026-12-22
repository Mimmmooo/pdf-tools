import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { RefreshCw, Star } from "lucide-react";
import AppHeader from "./components/AppHeader";
import ConverterDialog from "./components/ConverterDialog";
import ConvertPage from "./components/convert/ConvertPage";
import CreatePage from "./components/create/CreatePage";
import HomeScreen from "./components/HomeScreen";
import ColorDropper from "./components/ColorDropper";
import HoverTips from "./components/HoverTips";
import SettingsDialog from "./components/settings/SettingsDialog";
import type { SettingsSection } from "./components/settings/sections";
import UpdateDialog from "./components/UpdateDialog";
import UnsavedChangesDialog from "./components/UnsavedChangesDialog";
import PdfViewer from "./components/viewer/PdfViewer";
import { useAutoUpdate } from "./hooks/useAutoUpdate";
import { usePdfOpener } from "./hooks/usePdfOpener";
import { useTheme } from "./hooks/useTheme";
import { quitApp, useUnsavedChangesGuard } from "./hooks/useUnsavedChangesGuard";
import { openLink } from "./lib/links";
import { logError } from "./lib/log";
import { isDesktop, startUninstall } from "./lib/platform";
import { STAR_AFTER_LAUNCHES } from "./lib/preferences";
import { useConverterStore } from "./store/converterStore";
import { selectActiveDocument, useDocumentStore } from "./store/documentStore";
import { usePreferencesStore } from "./store/preferencesStore";
import { useUpdateStore } from "./store/updateStore";
import { useWorkStore } from "./store/workStore";

/** How long the note "PDF Studio was updated" stays. */
const UPDATED_NOTICE_MS = 12_000;

export default function App() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { dark, toggleTheme } = useTheme();
  const { openFromDialog, openBrowserFiles, openRecent } = usePdfOpener();
  const guard = useUnsavedChangesGuard();
  const activeDocument = useDocumentStore(selectActiveDocument);
  const error = useDocumentStore((state) => state.error);
  const restored = useWorkStore((state) => state.restored);
  const busy = useDocumentStore((state) => state.busy);
  const status = useDocumentStore((state) => state.status);
  const setError = useDocumentStore((state) => state.setError);
  const addDocuments = useDocumentStore((state) => state.addDocuments);
  // Convert and Create open on top of the PDFs or the start screen, and go back to the same one.
  const [base, setBase] = useState<"documents" | "home">("documents");
  const [tool, setTool] = useState<"convert" | "create" | null>(null);
  const view = tool ?? (activeDocument ? base : "home");
  const toggleTool = (next: "convert" | "create") =>
    setTool((current) => (current === next ? null : next));
  const show = (next: "documents" | "home") => {
    setBase(next);
    setTool(null);
  };
  const openings = useDocumentStore((state) => state.openings);
  useEffect(() => setBase("documents"), [openings]);

  // Settings, help and updates.
  useAutoUpdate();
  const [settings, setSettings] = useState<SettingsSection | null>(null);
  const update = useUpdateStore();
  const { lastVersion, skippedVersion, launches, starAnswered } = usePreferencesStore(
    (state) => state.preferences,
  );
  const updatePreferences = usePreferencesStore((state) => state.update);
  const justUpdated = lastVersion !== null && lastVersion !== __APP_VERSION__;
  const rememberVersion = useCallback(
    () => updatePreferences({ lastVersion: __APP_VERSION__ }),
    [updatePreferences],
  );
  useEffect(() => {
    if (lastVersion === null) rememberVersion();
  }, [lastVersion, rememberVersion]);
  // The note about the update goes away by itself after a while, unless the pointer is on it.
  const [noticeHeld, setNoticeHeld] = useState(false);
  useEffect(() => {
    if (!justUpdated || noticeHeld) return;
    const timer = window.setTimeout(rememberVersion, UPDATED_NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [justUpdated, noticeHeld, rememberVersion]);

  useEffect(() => {
    void useConverterStore.getState().refresh();
    const { preferences, update: change } = usePreferencesStore.getState();
    if (!preferences.starAnswered && preferences.launches <= STAR_AFTER_LAUNCHES) {
      change({ launches: preferences.launches + 1 });
    }
  }, []);
  const askForStar = !starAnswered && launches > STAR_AFTER_LAUNCHES && !justUpdated;

  const openSettings = useCallback((section: SettingsSection) => {
    useUpdateStore.getState().closePrompt();
    setSettings(section);
  }, []);
  const checkUpdates = useCallback(() => {
    openSettings("updates");
    if (isDesktop()) void useUpdateStore.getState().check(false);
  }, [openSettings]);

  // The macOS menu bar (PDF Studio → Settings…, Check for Updates…) and Ctrl/Cmd + comma.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key !== ",") return;
      event.preventDefault();
      openSettings("preferences");
    };
    window.addEventListener("keydown", onKeyDown);
    const menu = isDesktop()
      ? listen<string>("menu", ({ payload }) => {
          if (payload === "settings") openSettings("preferences");
          else if (payload === "check-updates") checkUpdates();
        })
      : null;
    menu?.catch((error: unknown) => logError("Could not listen to the menu bar:", error));
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      void menu?.then((stop) => stop()).catch(() => undefined);
    };
  }, [checkUpdates, openSettings]);

  // "Export before closing?" must not end up behind another window.
  const installNow = () => {
    setSettings(null);
    update.closePrompt();
    guard.requestQuit(() => void update.installAndRestart());
  };
  const uninstall = () => {
    setSettings(null);
    guard.requestQuit(() => {
      startUninstall().then(
        () => quitApp(false),
        (failure: unknown) => setError(String(failure)),
      );
    });
  };
  const asking = guard.prompt !== null;
  useEffect(() => {
    if (!asking) return;
    setSettings(null);
    useUpdateStore.getState().closePrompt();
    useConverterStore.getState().closeRequest();
  }, [asking]);

  // The desktop app uses the native dialog so files keep their path for saving.
  const openFiles = () => {
    if (isDesktop()) void openFromDialog();
    else fileInputRef.current?.click();
  };

  return (
    <main className="app">
      <AppHeader
        dark={dark}
        onToggleTheme={toggleTheme}
        onOpen={openFiles}
        view={view}
        onConvert={() => toggleTool("convert")}
        onCreate={() => toggleTool("create")}
        onShowDocuments={() => show("documents")}
        onHome={() => show("home")}
        onRequestClose={guard.requestCloseDocument}
        updateVersion={update.version === skippedVersion ? null : update.version}
        onOpenSettings={openSettings}
        onCheckUpdates={checkUpdates}
      />

      <input
        ref={fileInputRef}
        className="file-input"
        type="file"
        multiple
        accept=".pdf,application/pdf"
        aria-label="Choose PDF files"
        onChange={(event) => {
          const files = event.currentTarget.files;
          if (files) void openBrowserFiles(Array.from(files));
          event.currentTarget.value = "";
        }}
      />

      {/* Notes float over the page, under the header, so nothing below them moves. */}
      <div className="toasts">
        {error && (
          <div className="file-error" role="alert">
            <span>{error}</span>
            <button className="link-button" onClick={() => setError("")}>
              Dismiss
            </button>
          </div>
        )}

        {status && (
          <div className="notice" role="status">
            <span>{status}</span>
          </div>
        )}

        {restored.length > 0 && (
          <div className="notice" role="status">
            <span>
              Your changes to {restored.join(", ")} are back. <strong>Edit history</strong> in the
              toolbar shows every step.
            </span>
            <button className="link-button" onClick={() => useWorkStore.setState({ restored: [] })}>
              Dismiss
            </button>
          </div>
        )}

        {justUpdated && (
          <div
            className="notice"
            role="status"
            onPointerEnter={() => setNoticeHeld(true)}
            onPointerLeave={() => setNoticeHeld(false)}
            onFocus={() => setNoticeHeld(true)}
            onBlur={() => setNoticeHeld(false)}
          >
            <span>PDF Studio was updated to version {__APP_VERSION__}.</span>
            <button
              className="link-button"
              onClick={() => {
                rememberVersion();
                openSettings("whats-new");
              }}
            >
              See what’s new
            </button>
            <button className="link-button" onClick={rememberVersion}>
              Dismiss
            </button>
          </div>
        )}

        {askForStar && view === "home" && (
          <div className="notice" role="status">
            <Star size={16} />
            <span>Enjoying PDF Studio? A star on GitHub helps other people find it.</span>
            <button
              className="link-button"
              onClick={() => {
                updatePreferences({ starAnswered: true });
                openLink("repository");
              }}
            >
              Star on GitHub
            </button>
            <button
              className="link-button"
              onClick={() => updatePreferences({ starAnswered: true })}
            >
              No thanks
            </button>
          </div>
        )}
      </div>

      {view === "convert" && (
        <ConvertPage
          activeDocument={activeDocument}
          onOpenPdfs={(files) => {
            addDocuments(files, true);
            show("documents");
          }}
          onBack={() => setTool(null)}
        />
      )}

      {view === "create" && (
        <CreatePage
          activeDocument={activeDocument}
          onOpenPdfs={(files) => {
            addDocuments(files, true);
            show("documents");
          }}
          onShowDocument={() => show("documents")}
          onBack={() => setTool(null)}
        />
      )}

      {/* The viewer stays mounted behind the other screens, so zoom and mode are kept. */}
      <div className="view-documents" hidden={view !== "documents"}>
        {activeDocument && <PdfViewer key={activeDocument.id} document={activeDocument} />}
      </div>
      {view === "home" && (
        <div className="view-documents">
          <HomeScreen
            busy={busy}
            onOpen={openFiles}
            onConvert={() => setTool("convert")}
            onCreate={() => setTool("create")}
            onDropFiles={(files) => void openBrowserFiles(files)}
            onOpenRecent={(path) => void openRecent(path)}
          />
        </div>
      )}

      {guard.prompt && (
        <UnsavedChangesDialog
          prompt={guard.prompt}
          kept={guard.kept}
          busy={guard.exporting}
          onExport={guard.exportAll}
          onKeep={guard.keep}
          onDiscard={guard.discard}
          onCancel={guard.cancel}
        />
      )}

      {settings && (
        <SettingsDialog
          section={settings}
          onSectionChange={setSettings}
          onClose={() => setSettings(null)}
          onInstallUpdate={installNow}
          onUninstall={uninstall}
        />
      )}
      {!settings && !asking && <ConverterDialog />}
      {update.promptOpen && !settings && !asking && <UpdateDialog onInstall={installNow} />}
      {update.status === "installing" && (
        <div className="modal-backdrop">
          <div className="modal installing" role="alertdialog" aria-label="Installing the update">
            <RefreshCw className="spin" size={22} />
            <h2>Installing PDF Studio {update.version}…</h2>
            <p>This takes a moment. Please don’t turn off your computer.</p>
          </div>
        </div>
      )}

      {view === "home" && <footer>Your files never leave this computer.</footer>}
      <HoverTips />
      <ColorDropper />
    </main>
  );
}
