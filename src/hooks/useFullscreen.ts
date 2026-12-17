import { useEffect, useRef } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { logError } from "../lib/log";
import { isDesktop } from "../lib/platform";

/** Window changes run one after another, so leaving never overtakes entering. */
let queue: Promise<void> = Promise.resolve();
const enqueue = (task: () => Promise<void>) => {
  queue = queue.then(task).catch((error: unknown) => logError("Full screen failed:", error));
};

/**
 * While `active`, fills the screen with the page: the window goes full screen and the app's bars
 * are hidden (`is-reading` in styles.css). `onExit` runs when the system ends full screen.
 */
export function useFullscreen(active: boolean, onExit: () => void): void {
  const exit = useRef(onExit);
  exit.current = onExit;

  useEffect(() => {
    if (!active) return;
    const root = document.documentElement;
    root.classList.add("is-reading");
    const cleanUps: Array<() => void> = [() => root.classList.remove("is-reading")];

    if (isDesktop()) {
      const appWindow = getCurrentWindow();
      let before = false;
      let entered = false;
      let stopped = false;
      enqueue(async () => {
        before = await appWindow.isFullscreen();
        entered = before;
        const unlisten = await appWindow.onResized(() => {
          void appWindow.isFullscreen().then((now) => {
            if (stopped) return;
            // Resizes on the way in still report "not full screen".
            if (now) entered = true;
            else if (entered) exit.current();
          });
        });
        cleanUps.push(unlisten);
        if (stopped) unlisten();
        else if (!before) await appWindow.setFullscreen(true);
      });
      cleanUps.push(() => {
        stopped = true;
        enqueue(async () => {
          if (!before) await appWindow.setFullscreen(false);
        });
      });
    } else {
      const onChange = () => {
        if (!document.fullscreenElement) exit.current();
      };
      // Refused by some browsers; the page then just fills the window.
      root.requestFullscreen?.().catch(() => undefined);
      document.addEventListener("fullscreenchange", onChange);
      cleanUps.push(() => {
        document.removeEventListener("fullscreenchange", onChange);
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      });
    }
    return () => cleanUps.forEach((cleanUp) => cleanUp());
  }, [active]);
}
