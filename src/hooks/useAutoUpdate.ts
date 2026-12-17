import { useEffect } from "react";
import { isDesktop } from "../lib/platform";
import { isCheckDue } from "../lib/updates";
import { usePreferencesStore } from "../store/preferencesStore";
import { useUpdateStore } from "../store/updateStore";

/** Wait until the window has settled and any PDF from the launch is open. */
const START_DELAY = 4000;
const HOUR = 60 * 60 * 1000;

/** Looks for updates in the background, as often as the user chose (or never). */
export function useAutoUpdate(): void {
  useEffect(() => {
    // Development builds cannot install updates, so they do not look for them either.
    if (!isDesktop() || import.meta.env.DEV) return;
    const checkIfDue = (starting: boolean) => {
      const { updateMode, updateFrequency, lastUpdateCheck } =
        usePreferencesStore.getState().preferences;
      if (isCheckDue(updateMode, updateFrequency, lastUpdateCheck, Date.now(), starting)) {
        void useUpdateStore.getState().check(true);
      }
    };
    const start = window.setTimeout(() => checkIfDue(true), START_DELAY);
    const repeat = window.setInterval(() => checkIfDue(false), HOUR);
    return () => {
      window.clearTimeout(start);
      window.clearInterval(repeat);
    };
  }, []);
}
