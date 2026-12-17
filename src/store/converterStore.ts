import { create } from "zustand";
import { logError } from "../lib/log";
import {
  cancelConverterInstall,
  getConverterStatus,
  installConverter,
  removeConverter,
} from "../lib/platform";
import type { ConverterProgress, ConverterSource } from "../lib/platform";

/** What the user wanted to do when the app found that it needs LibreOffice. */
export interface ConverterRequest {
  /** For example "Word to PDF". */
  task: string;
  /** The simpler conversion the app can do by itself, if there is one. */
  basic?: { description: string; start: () => void };
}

interface ConverterState {
  /** Where LibreOffice comes from, null when there is none, "checking" until known. */
  source: ConverterSource | null | "checking";
  /** Size of the download, or null when it cannot be added from inside the app. */
  downloadSize: number | null;
  installing: boolean;
  progress: ConverterProgress | null;
  error: string;
  /** Shows the "This needs LibreOffice" window. */
  request: ConverterRequest | null;
  refresh: () => Promise<void>;
  install: () => Promise<void>;
  cancel: () => void;
  remove: () => Promise<void>;
  ask: (request: ConverterRequest) => void;
  closeRequest: () => void;
}

const text = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export const useConverterStore = create<ConverterState>()((set, get) => ({
  source: "checking",
  downloadSize: null,
  installing: false,
  progress: null,
  error: "",
  request: null,

  refresh: async () => {
    try {
      set(await getConverterStatus());
    } catch (error) {
      logError("Could not look for LibreOffice:", error);
      set({ source: null });
    }
  },

  install: async () => {
    if (get().installing) return;
    set({ installing: true, progress: null, error: "" });
    try {
      await installConverter((progress) => set({ progress }));
    } catch (error) {
      if (text(error) !== "cancelled") {
        logError("LibreOffice could not be installed:", error);
        set({ error: text(error) });
      }
    }
    await get().refresh();
    set({ installing: false, progress: null });
  },

  cancel: () => {
    cancelConverterInstall().catch((error: unknown) =>
      logError("Could not stop the installation:", error),
    );
  },

  remove: async () => {
    set({ error: "" });
    try {
      await removeConverter();
    } catch (error) {
      logError("LibreOffice could not be removed:", error);
      set({ error: text(error) });
    }
    await get().refresh();
  },

  ask: (request) => set({ request, error: "" }),
  closeRequest: () => set({ request: null }),
}));

/** Whether conversions with LibreOffice work right now. */
export const selectConverterReady = ({ source }: ConverterState): boolean =>
  source !== null && source !== "checking";
/** Known to be missing (not just "still checking"). */
export const selectConverterMissing = ({ source }: ConverterState): boolean => source === null;
