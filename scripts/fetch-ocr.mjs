// Download the text reading data into public/ocr, where the app reads it from. The files come
// from their own projects at a fixed version and are checked byte for byte, so every build has
// the same ones. Files that are there already and right are left alone. Runs before `npm run dev`
// and `npm run build`; see THIRD_PARTY_NOTICES.md for their licences.
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const folder = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "ocr");

const TESSDATA_FAST =
  "https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/87416418657359cb625c412a48b6e1d6d41c29bd";
const TESSDATA =
  "https://raw.githubusercontent.com/tesseract-ocr/tessdata/ced78752cc61322fb554c280d13360b35b8684e4";
const PADDLE_ONNX =
  "https://huggingface.co/monkt/paddleocr-onnx/resolve/7b02d0a30a07ba2b92ad1ff5a8941ae2c633de65/languages/english";

const FILES = [
  {
    name: "eng.traineddata",
    url: `${TESSDATA_FAST}/eng.traineddata`,
    sha256: "7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2",
  },
  {
    name: "Bengali.traineddata",
    url: `${TESSDATA_FAST}/script/Bengali.traineddata`,
    sha256: "d04c2064bd0ffcd18488c4048d40d88ab056185f3462c2337b52f9e6c51158e5",
  },
  {
    name: "ben.traineddata",
    url: `${TESSDATA}/ben.traineddata`,
    sha256: "6023b62209ffcc089452781ab963144f7b21cea78f61d1cfb0d98d490249f828",
  },
  {
    // PaddleOCR's PP-OCRv5 English recognition model, as ONNX.
    name: "latin.onnx",
    url: `${PADDLE_ONNX}/rec.onnx`,
    sha256: "4e16deb22c4da6468bdca539b2cd3c8687825538b67109177c47d359ab994cd7",
  },
  {
    name: "latin.txt",
    url: `${PADDLE_ONNX}/dict.txt`,
    sha256: "e025a66d31f327ba0c232e03f407ae8d105e1e709e7ccb3f408aa778c24e70d6",
  },
];

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

async function download(url) {
  let last;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      last = error;
      await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
    }
  }
  throw new Error(`Could not download ${url}: ${last?.message ?? last}`);
}

await mkdir(folder, { recursive: true });
for (const file of FILES) {
  const path = join(folder, file.name);
  const there = await readFile(path).catch(() => null);
  if (there && sha256(there) === file.sha256) continue;
  console.log(`Downloading ${file.name}…`);
  const bytes = await download(file.url);
  if (sha256(bytes) !== file.sha256) {
    throw new Error(`${file.name} from ${file.url} is not the expected file.`);
  }
  await writeFile(`${path}.part`, bytes);
  await rename(`${path}.part`, path);
}
