import { logError } from "./log";
import { isDesktop, openLinkInSystem } from "./platform";

/** Addresses the app can open. The desktop app has its own copy of them in links.rs. */
export const LINKS = {
  repository: "https://github.com/Mimmmooo/pdf-tools",
  mim: "https://github.com/Mimmmooo",
  ayon: "https://github.com/hasiiib",
  suggestion: "mailto:hasiibur.rahmaan@gmail.com?subject=PDF%20Studio%20suggestion",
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
