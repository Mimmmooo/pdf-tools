import { useId } from "react";
import { LOGO_VIEW_BOX, logoDrawing, THEME_LOGO } from "../lib/logo";

/** The PDF Studio mark, in the colours of the theme. Same drawing as the app icon. */
export default function Logo({ size = 28, className }: { size?: number; className?: string }) {
  const id = `logo${useId().replace(/:/g, "")}`;
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox={LOGO_VIEW_BOX}
      role="img"
      aria-label="PDF Studio"
      dangerouslySetInnerHTML={{ __html: logoDrawing(id, THEME_LOGO) }}
    />
  );
}
