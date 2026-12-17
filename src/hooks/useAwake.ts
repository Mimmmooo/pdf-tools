import { useEffect, useState } from "react";

const IDLE_TIME = 2500;

/** True while the pointer moves or something scrolls, for controls that fade away when idle. */
export function useAwake(enabled: boolean): boolean {
  const [awake, setAwake] = useState(true);
  useEffect(() => {
    if (!enabled) return;
    let timer = window.setTimeout(() => setAwake(false), IDLE_TIME);
    const wake = () => {
      setAwake(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setAwake(false), IDLE_TIME);
    };
    window.addEventListener("pointermove", wake, { passive: true });
    window.addEventListener("scroll", wake, { passive: true, capture: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointermove", wake);
      window.removeEventListener("scroll", wake, { capture: true });
    };
  }, [enabled]);
  return awake;
}
