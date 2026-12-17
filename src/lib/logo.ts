/** The PDF Studio mark: a folded page on a tile in the theme's colours, with a spark. */

/** CSS colours, or CSS variables when the drawing is part of the page. */
export interface LogoColors {
  light: string;
  main: string;
  second: string;
}

/** Follows the page's theme by itself. */
export const THEME_LOGO: LogoColors = {
  light: "var(--iris-light)",
  main: "var(--iris)",
  second: "var(--violet)",
};

export const LOGO_VIEW_BOX = "64 64 896 896";

const stop = (offset: number, color: string, opacity = 1) =>
  `<stop offset="${offset}" style="stop-color:${color};stop-opacity:${opacity}"/>`;

/** The drawing inside the `<svg>` element. `id` keeps the gradients of several logos apart. */
export function logoDrawing(id: string, { light, main, second }: LogoColors): string {
  const fill = (name: string) => `fill="url(#${id}-${name})"`;
  const tile = '<rect x="64" y="64" width="896" height="896" rx="208"';
  return `<defs>
<linearGradient id="${id}-tile" x1="0" y1="0" x2="1" y2="1">${stop(0, light)}${stop(0.55, main)}${stop(1, second)}</linearGradient>
<radialGradient id="${id}-glow" cx="0.28" cy="0.18" r="0.75">${stop(0, "#fff", 0.35)}${stop(1, "#fff", 0)}</radialGradient>
<linearGradient id="${id}-page" x1="0" y1="0" x2="0" y2="1">${stop(0, "#fff")}${stop(1, "#f1f2fb")}</linearGradient>
<linearGradient id="${id}-spark" x1="0" y1="0" x2="1" y2="1">${stop(0, "#ffd27a")}${stop(1, "#ff9f2e")}</linearGradient>
</defs>
${tile} ${fill("tile")}/>
${tile} ${fill("glow")}/>
<rect x="300" y="250" width="400" height="520" rx="44" fill="#fff" opacity="0.5" transform="rotate(-9 512 540)"/>
<path d="M362 232 H588 L712 356 V752 Q712 792 672 792 H362 Q322 792 322 752 V272 Q322 232 362 232 Z" ${fill("page")}/>
<path d="M588 232 V316 Q588 356 628 356 H712 Z" style="fill:${main}" opacity="0.45"/>
<g style="fill:${main}">
<rect x="390" y="452" width="250" height="30" rx="15" opacity="0.9"/>
<rect x="390" y="522" width="250" height="30" rx="15" opacity="0.55"/>
<rect x="390" y="592" width="160" height="30" rx="15" opacity="0.55"/>
</g>
<g class="logo-spark" transform="translate(704 300)">
<path d="M0 -118 C14 -40 40 -14 118 0 C40 14 14 40 0 118 C-14 40 -40 14 -118 0 C-40 -14 -14 -40 0 -118 Z" ${fill("spark")} stroke="#fff" stroke-width="14" stroke-linejoin="round"/>
<circle cx="96" cy="-92" r="20" fill="#fff" opacity="0.95"/>
</g>`;
}

/** The logo as a picture of its own, with the margin that app icons have. */
export function appIconSvg(colors: LogoColors, size: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1024 1024">${logoDrawing("icon", colors)}</svg>`;
}
