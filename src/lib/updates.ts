import type { UpdateFrequency, UpdateMode } from "./preferences";

const HOUR = 60 * 60 * 1000;

/** How often the app looks for updates while it stays open on "every start". */
const INTERVAL: Record<UpdateFrequency, number> = {
  launch: 24 * HOUR,
  daily: 24 * HOUR,
  weekly: 7 * 24 * HOUR,
};

/** Whether an automatic check is due. `starting` is true for the check right after launch. */
export function isCheckDue(
  mode: UpdateMode,
  frequency: UpdateFrequency,
  lastCheck: number,
  now: number,
  starting: boolean,
): boolean {
  if (mode === "off") return false;
  if (starting && frequency === "launch") return true;
  // A last check in the future means the clock was changed; check again.
  return lastCheck > now || now - lastCheck >= INTERVAL[frequency];
}

export function formatMegabytes(bytes: number): string {
  return `${Math.round(bytes / 1_000_000)} MB`;
}

/** "3 hours ago", for the Updates page. */
export function formatLastCheck(lastCheck: number, now: number): string {
  if (lastCheck <= 0) return "Not checked yet";
  const minutes = Math.floor((now - lastCheck) / 60_000);
  if (minutes < 1) return "Checked just now";
  const [count, unit] =
    minutes < 60
      ? [minutes, "minute"]
      : minutes < 24 * 60
        ? [Math.floor(minutes / 60), "hour"]
        : [Math.floor(minutes / (24 * 60)), "day"];
  return `Checked ${count} ${unit}${count === 1 ? "" : "s"} ago`;
}
