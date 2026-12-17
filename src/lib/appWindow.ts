import { logError } from "./log";
import { appIconSvg } from "./logo";
import { isDesktop, setAppIcon, setTitleBar } from "./platform";
import { DEFAULT_DARK, DEFAULT_LIGHT, mixColors, themeVariables } from "./theme";
import type { Theme } from "./theme";

const ICON_SIZE = 512;
/** Colours change quickly while a theme is being made; the icon waits for them to settle. */
const SETTLE_TIME = 250;

let timer: number | undefined;

async function drawIcon(theme: Theme): Promise<Uint8Array> {
  const svg = appIconSvg(
    { light: mixColors(theme.accent, "#ffffff", 0.14), main: theme.accent, second: theme.accent2 },
    ICON_SIZE,
  );
  const picture = new Image();
  picture.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await picture.decode();
  const canvas = document.createElement("canvas");
  canvas.width = ICON_SIZE;
  canvas.height = ICON_SIZE;
  canvas.getContext("2d")?.drawImage(picture, 0, 0, ICON_SIZE, ICON_SIZE);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("The icon could not be drawn.");
  return new Uint8Array(await blob.arrayBuffer());
}

/** Give the title bar and the icon in the Dock or taskbar the theme's colours (desktop only). */
export function updateAppWindow(theme: Theme): void {
  if (!isDesktop()) return;
  setTitleBar(theme.background, themeVariables(theme)["--ink"]).catch((error: unknown) =>
    logError("Could not colour the title bar:", error),
  );
  const standard = theme.id === DEFAULT_LIGHT || theme.id === DEFAULT_DARK;
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    drawIcon(theme)
      .then((png) => setAppIcon(png, standard))
      .catch((error: unknown) => logError("Could not change the app icon:", error));
  }, SETTLE_TIME);
}
