/**
 * Fonts of Microsoft Office and other programs that may not be given away with an app, and the
 * open font that comes with PDF Studio and looks most like each. The font menu finds the open
 * font under both names.
 */
export const LOOK_ALIKES: Record<string, string> = {
  // Letters of the same width: text keeps its line breaks.
  Arial: "Arimo",
  Calibri: "Carlito",
  Cambria: "Caladea",
  "Courier New": "Cousine",
  Georgia: "Gelasio",
  "Times New Roman": "Tinos",
  // Close in shape.
  Aptos: "Figtree",
  "Arial Black": "Archivo Black",
  "Arial Narrow": "Archivo Narrow",
  "Arial Rounded MT Bold": "Varela Round",
  Avenir: "Nunito Sans",
  Bahnschrift: "Barlow",
  "Baskerville Old Face": "Libre Baskerville",
  "Bauhaus 93": "Righteous",
  "Bodoni MT": "Libre Bodoni",
  "Book Antiqua": "Cardo",
  "Bradley Hand ITC": "Indie Flower",
  Broadway: "Limelight",
  "Brush Script MT": "Kaushan Script",
  Candara: "Alegreya Sans",
  "Century Gothic": "Questrial",
  "Century Schoolbook": "Old Standard TT",
  "Comic Sans MS": "Comic Neue",
  Consolas: "Inconsolata",
  Constantia: "Source Serif 4",
  "Copperplate Gothic": "Cinzel",
  Corbel: "Source Sans 3",
  "Edwardian Script ITC": "Pinyon Script",
  Elephant: "Abril Fatface",
  "Franklin Gothic": "Libre Franklin",
  Futura: "Jost",
  Garamond: "EB Garamond",
  "Gill Sans MT": "Cabin",
  "Goudy Old Style": "Sorts Mill Goudy",
  Haettenschweiler: "Bebas Neue",
  Helvetica: "Arimo",
  Impact: "Anton",
  "Ink Free": "Patrick Hand",
  "Lucida Console": "PT Mono",
  "Lucida Handwriting": "Courgette",
  "Old English Text MT": "UnifrakturMaguntia",
  "Palace Script MT": "Great Vibes",
  Perpetua: "Cormorant Garamond",
  Rockwell: "Rokkitt",
  "Segoe Print": "Kalam",
  "Segoe Script": "Sacramento",
  "Segoe UI": "Open Sans",
  "Sitka Text": "Literata",
  Stencil: "Stardos Stencil",
  Tahoma: "Noto Sans",
  "Trebuchet MS": "Fira Sans",
  "Tw Cen MT": "Jost",
  Verdana: "Open Sans",
  "Wingdings 2": "Noto Sans Symbols 2",
};

const likes = new Map<string, string[]>();
for (const [name, open] of Object.entries(LOOK_ALIKES)) {
  likes.set(open, [...(likes.get(open) ?? []), name]);
}

/** The well-known fonts that an open font looks like. */
export const looksLike = (family: string): string[] => likes.get(family) ?? [];

/** A family of Google Fonts, from the list made by `scripts/build-font-list.py`. */
export interface GoogleFont {
  name: string;
  kind: string;
  bangla: boolean;
}

const KINDS: Record<string, string> = {
  s: "Sans serif",
  r: "Serif",
  m: "Monospace",
  d: "Display",
  h: "Handwriting",
};

let googleFonts: Promise<GoogleFont[]> | undefined;

/** Every family that can be added. */
export function loadGoogleFonts(): Promise<GoogleFont[]> {
  googleFonts ??= import("./googleFonts.json").then(({ default: list }) =>
    list.map((entry) => {
      const [name, kind] = entry.split("|");
      return { name, kind: KINDS[kind[0]], bangla: kind.endsWith("b") };
    }),
  );
  return googleFonts;
}

/** Whether every word typed in a font search is in the name, or in a name it stands in for. */
export function matchesFont(query: string, names: string[]): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return names.some((name) => {
    const text = name.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}
