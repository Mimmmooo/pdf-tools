import { uprightMatrix, type ImageAnnotation } from "../annotations";

/**
 * How a point on the page maps to a pixel of the picture drawn in `box`: the matrix a, b, c, d,
 * e, f of a canvas transform, for a picture `width` × `height` pixels. Pictures are stored from
 * their top row down, the page counts upwards from its bottom.
 */
export function pageToPixels(
  picture: Pick<ImageAnnotation, "box" | "turn">,
  width: number,
  height: number,
): [number, number, number, number, number, number] {
  const [a, b, c, d, e, f] = uprightMatrix(picture.box, picture.turn);
  const det = a * d - b * c;
  // The page point p is e, f + a, b · u + c, d · w, where u runs along the picture's rows from
  // 0 to 1 and w up its columns from 0 at the bottom to 1 at the top.
  return [
    (width * d) / det,
    (height * b) / det,
    (-width * c) / det,
    (-height * a) / det,
    (width * (c * f - d * e)) / det,
    height + (height * (a * f - b * e)) / det,
  ];
}

function load(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("The picture could not be read."));
    image.src = src;
  });
}

/**
 * The picture with the eraser's way taken out of it, `radius` points wide to each side, as a PNG
 * data URL; an empty string when nothing is left of it. `path` is a flat list x0, y0, x1, y1… on
 * the page.
 */
export async function erasePicture(
  picture: ImageAnnotation,
  path: number[],
  radius: number,
): Promise<string> {
  const image = await load(picture.src);
  const [width, height] = [image.naturalWidth, image.naturalHeight];
  if (!width || !height) return picture.src;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return picture.src;
  context.drawImage(image, 0, 0);
  context.globalCompositeOperation = "destination-out";
  context.setTransform(...pageToPixels(picture, width, height));
  context.fillStyle = "#000";
  context.strokeStyle = "#000";
  context.lineWidth = radius * 2;
  context.lineCap = "round";
  context.lineJoin = "round";
  context.beginPath();
  if (path.length <= 2) {
    context.arc(path[0], path[1], radius, 0, Math.PI * 2);
    context.fill();
  } else {
    context.moveTo(path[0], path[1]);
    for (let index = 2; index + 1 < path.length; index += 2) {
      context.lineTo(path[index], path[index + 1]);
    }
    context.stroke();
  }
  const pixels = context.getImageData(0, 0, width, height).data;
  let left = false;
  for (let index = 3; index < pixels.length; index += 4) {
    if (pixels[index] !== 0) {
      left = true;
      break;
    }
  }
  return left ? canvas.toDataURL("image/png") : "";
}
