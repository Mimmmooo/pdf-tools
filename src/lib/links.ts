import { logError } from "./log";
import { isDesktop, openLinkInSystem, openWebLinkInSystem } from "./platform";

/** Addresses the app can open. The desktop app has its own copy of them in links.rs. */
export const LINKS = {
  repository: "https://github.com/Mimmmooo/pdf-tools",
  mim: "https://github.com/Mimmmooo",
  ayon: "https://github.com/hasiiib",
  suggestion: "mailto:hasiibur.rahmaan@gmail.com?subject=PDF%20Studio%20suggestion",
  "section-planner": "https://section-planner.pages.dev/",
  "fee-calculator": "https://uiu-fee.pages.dev",
  "study-rag": "https://github.com/Mimmmooo/StudyRAG",
  "travel-partner": "https://github.com/hasiiib/Travel-Partner",
  "download-manager": "https://github.com/hasiiib/download-manager",
  "earbud-manager": "https://github.com/Mimmmooo/earbud-manager",
} as const;

export type LinkName = keyof typeof LINKS;

export const SUGGESTION_EMAIL = "hasiibur.rahmaan@gmail.com";

/** Open a page in the browser, or a new message in the mail app. */
export function openLink(name: LinkName): void {
  if (!isDesktop()) {
    window.open(LINKS[name], "_blank", "noopener");
    return;
  }
  openLinkInSystem(name).catch((error: unknown) => logError("Could not open a link:", error));
}

/** The address of a link in a PDF, when it is a web page or an e-mail address. */
export function webAddress(address: string): string | null {
  try {
    const url = new URL(address);
    return ["http:", "https:", "mailto:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

/** Open a link of a PDF, which the user clicked, in the browser or mail app. */
export function openWebLink(address: string): void {
  const safe = webAddress(address);
  if (!safe) return;
  if (!isDesktop()) {
    window.open(safe, "_blank", "noopener,noreferrer");
    return;
  }
  openWebLinkInSystem(safe).catch((error: unknown) => logError("Could not open a link:", error));
}
