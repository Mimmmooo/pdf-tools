import { useEffect, useState } from "react";
import { logError } from "../../lib/log";
import { getOfficeStatus } from "../../lib/platform";
import type { OfficeStatus } from "../../lib/platform";

export function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Whether the built-in document converter is available ("checking" until known). */
export function useOfficeStatus() {
  const [office, setOffice] = useState<OfficeStatus | "checking">("checking");
  useEffect(() => {
    let cancelled = false;
    getOfficeStatus()
      .then((value) => !cancelled && setOffice(value))
      .catch(() => !cancelled && setOffice(null));
    return () => {
      cancelled = true;
    };
  }, []);
  return office;
}

/** Busy flag, progress message and error for one conversion or creation task. */
export function useTask() {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const run = async (task: () => Promise<string>) => {
    setBusy(true);
    setError("");
    setStatus("Working…");
    try {
      setStatus(await task());
    } catch (failure) {
      logError("Conversion failed:", failure);
      setStatus("");
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  };
  return { busy, status, error, setStatus, setError, run };
}
