import { create } from "zustand";
import { newerReleases, parseChangelog } from "../lib/changelog";
import type { ReleaseNotes } from "../lib/changelog";
import { logError, logInfo } from "../lib/log";
import { checkForUpdate, downloadUpdate, installUpdate, restartApp } from "../lib/platform";
import { usePreferencesStore } from "./preferencesStore";

export type UpdateStatus =
  | "idle"
  | "checking"
  | "current"
  | "available"
  | "downloading"
  | "ready"
  | "installing";

interface UpdateState {
  status: UpdateStatus;
  version: string | null;
  /** What's new between this version and the new one. */
  notes: ReleaseNotes[];
  progress: { received: number; total: number | null } | null;
  error: string;
  /** Whether the update pop-up is showing. */
  promptOpen: boolean;
  /** Look for an update. Automatic checks fail quietly and respect "Skip this version". */
  check: (automatic: boolean) => Promise<void>;
  download: () => Promise<void>;
  /** Install the downloaded update; true when it worked. `restart` opens the new version. */
  install: (restart: boolean) => Promise<boolean>;
  installAndRestart: () => Promise<void>;
  skip: () => void;
  openPrompt: () => void;
  closePrompt: () => void;
}

const text = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export const useUpdateStore = create<UpdateState>()((set, get) => ({
  status: "idle",
  version: null,
  notes: [],
  progress: null,
  error: "",
  promptOpen: false,

  check: async (automatic) => {
    const before = get().status;
    if (before === "checking" || before === "downloading" || before === "installing") return;
    set({ status: "checking", error: "" });
    const preferences = usePreferencesStore.getState();
    try {
      const found = await checkForUpdate();
      preferences.update({ lastUpdateCheck: Date.now() });
      if (!found) {
        set({ status: "current", version: null, notes: [], promptOpen: false });
        return;
      }
      logInfo(`Update available: ${found.version}`);
      set({
        status: found.downloaded ? "ready" : "available",
        version: found.version,
        notes: newerReleases(parseChangelog(found.notes), __APP_VERSION__),
      });
      const { updateMode, skippedVersion } = usePreferencesStore.getState().preferences;
      // A check the user asked for shows its result on the Updates page.
      if (!automatic || found.version === skippedVersion) return;
      if (updateMode === "notify") set({ promptOpen: true });
      else if (found.downloaded) set({ promptOpen: updateMode === "download" });
      else if (updateMode !== "off") {
        await get().download();
        if (get().status === "ready") set({ promptOpen: updateMode === "download" });
      }
    } catch (error) {
      logError("Update check failed:", error);
      set({
        // An update found earlier stays available when a later check fails.
        status: get().version ? before : "idle",
        error: automatic ? "" : "PDF Studio couldn’t check for updates. Check your connection.",
      });
    }
  },

  download: async () => {
    if (get().status !== "available") return;
    set({ status: "downloading", progress: null, error: "" });
    try {
      await downloadUpdate((progress) => set({ progress }));
      set({ status: "ready", progress: null });
    } catch (error) {
      logError("Update download failed:", error);
      set({
        status: "available",
        progress: null,
        error: `The update could not be downloaded. ${text(error)}`,
      });
    }
  },

  install: async (restart) => {
    if (get().status !== "ready") return false;
    set({ status: "installing", error: "" });
    try {
      await installUpdate(restart);
      return true;
    } catch (error) {
      logError("Update installation failed:", error);
      // Back to "available": a damaged package was removed and has to be downloaded again;
      // an intact one is found on disk at once.
      set({ status: "available", error: `The update could not be installed. ${text(error)}` });
      return false;
    }
  },

  installAndRestart: async () => {
    if (await get().install(true)) await restartApp();
    else set({ promptOpen: true });
  },

  skip: () => {
    usePreferencesStore.getState().update({ skippedVersion: get().version });
    set({ promptOpen: false });
  },
  openPrompt: () => set({ promptOpen: true }),
  closePrompt: () => set({ promptOpen: false }),
}));

/** True when a downloaded update should be installed while the app quits. */
export function installsOnQuit(): boolean {
  const { updateMode, skippedVersion } = usePreferencesStore.getState().preferences;
  const { status, version } = useUpdateStore.getState();
  return updateMode === "install" && status === "ready" && version !== skippedVersion;
}
