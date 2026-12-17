import { useState } from "react";
import { logError } from "../../lib/log";

export function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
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
