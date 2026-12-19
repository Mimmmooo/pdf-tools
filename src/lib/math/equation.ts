import { mathjax } from "mathjax-full/js/mathjax.js";
import { TeX } from "mathjax-full/js/input/tex.js";
import { SVG } from "mathjax-full/js/output/svg.js";
import { liteAdaptor } from "mathjax-full/js/adaptors/liteAdaptor.js";
import type { LiteElement, LiteNode } from "mathjax-full/js/adaptors/lite/Element.js";
import { RegisterHTMLHandler } from "mathjax-full/js/handlers/html.js";
import "mathjax-full/js/input/tex/base/BaseConfiguration.js";
import "mathjax-full/js/input/tex/ams/AmsConfiguration.js";
import "mathjax-full/js/input/tex/boldsymbol/BoldsymbolConfiguration.js";
import "mathjax-full/js/input/tex/cancel/CancelConfiguration.js";
import { flattenPath, multiply, parseTransform, rectPath } from "./svgPath";
import type { Matrix } from "./svgPath";

/** A formula as one filled outline, with y pointing up. */
export interface Equation {
  path: string;
  /** Width and height of the formula, in thousandths of the font size. */
  size: [width: number, height: number];
}

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const formulas = mathjax.document("", {
  InputJax: new TeX({
    packages: ["base", "ams", "boldsymbol", "cancel"],
    // MathJax has its own kind of error, which is not an Error.
    formatError: (_: unknown, error: { message: string }) => {
      throw new Error(error.message);
    },
  }),
  OutputJax: new SVG({ fontCache: "none" }),
});

const length = (value: string | undefined) => Number.parseFloat(value ?? "") || 0;

function collect(node: LiteElement, matrix: Matrix, out: string[]) {
  const attribute = (name: string) => node.attributes[name] as string | undefined;
  let own = multiply(matrix, parseTransform(attribute("transform")));
  switch (node.kind) {
    case "path":
      if (attribute("d")) out.push(flattenPath(attribute("d")!, own));
      return;
    case "rect": {
      const [width, height] = [length(attribute("width")), length(attribute("height"))];
      // Outlined boxes (\boxed) have a border around an empty middle.
      const border = attribute("fill") === "none" ? length(attribute("stroke-width")) || 60 : 0;
      const [x, y] = [length(attribute("x")), length(attribute("y"))];
      if (border) {
        out.push(
          rectPath(x, y, width, border, own),
          rectPath(x, y + height - border, width, border, own),
          rectPath(x, y, border, height, own),
          rectPath(x + width - border, y, border, height, own),
        );
      } else if (width > 0 && height > 0) out.push(rectPath(x, y, width, height, own));
      return;
    }
    case "line": {
      const [x1, y1, x2, y2] = ["x1", "y1", "x2", "y2"].map((name) => length(attribute(name)));
      const half = (length(attribute("stroke-width")) || 60) / 2;
      const distance = Math.hypot(x2 - x1, y2 - y1) || 1;
      const [dx, dy] = [((y1 - y2) / distance) * half, ((x2 - x1) / distance) * half];
      out.push(
        flattenPath(
          `M${x1 + dx} ${y1 + dy}L${x2 + dx} ${y2 + dy}L${x2 - dx} ${y2 - dy}L${x1 - dx} ${y1 - dy}Z`,
          own,
        ),
      );
      return;
    }
    case "text":
      throw new Error("Formulas can hold Latin and Greek letters, digits and signs only.");
    case "svg": {
      // A nested drawing (stretched signs): its view box fills its own width and height.
      const view = attribute("viewBox")
        ?.split(/[\s,]+/)
        .map(Number);
      if (view && out !== undefined && attribute("data-nested")) {
        const scale = [
          length(attribute("width")) / view[2] || 1,
          length(attribute("height")) / view[3] || 1,
        ];
        own = multiply(own, [
          scale[0],
          0,
          0,
          scale[1],
          length(attribute("x")) - view[0] * scale[0],
          length(attribute("y")) - view[1] * scale[1],
        ]);
      }
      break;
    }
    default:
      break;
  }
  for (const child of node.children as LiteNode[]) {
    if (!("children" in child)) continue;
    if (child.kind === "svg") child.attributes["data-nested"] = "1";
    collect(child, own, out);
  }
}

/** Draw a LaTeX formula. Throws with a readable message when it has a mistake. */
export function drawFormula(tex: string): Equation {
  if (!tex.trim()) throw new Error("Type a formula first.");
  const container = formulas.convert(tex, { display: true }) as LiteElement;
  const svg = container.children.find(
    (child): child is LiteElement => "children" in child && child.kind === "svg",
  );
  const view = (svg?.attributes.viewBox as string | undefined)?.split(/\s+/).map(Number);
  if (!svg || !view) throw new Error("This formula could not be drawn.");
  const paths: string[] = [];
  // SVG has y pointing down, PDF up.
  collect(svg, [1, 0, 0, -1, -view[0], view[1] + view[3]], paths);
  const path = paths.join("");
  if (!path) throw new Error("This formula is empty.");
  return { path, size: [view[2], view[3]] };
}
