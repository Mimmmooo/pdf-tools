/// <reference lib="webworker" />
import { pictureKey, prepare } from "./prepare";
import type { Picture, Prepared } from "./prepare";

/** Makes the pictures of pages ready to be read, away from the page so that it stays smooth. */

/** With `key`, the picture is made ready; without, only its key is worked out. */
export interface PrepareRequest {
  id: number;
  picture: Picture;
  key?: string;
}

export type PrepareAnswer =
  | { id: number; prepared: Prepared }
  | { id: number; key: string; picture: Picture }
  | { id: number; error: string };

self.onmessage = ({ data: { id, picture, key } }: MessageEvent<PrepareRequest>) => {
  try {
    if (key === undefined) {
      const answer: PrepareAnswer = { id, key: pictureKey(picture), picture };
      self.postMessage(answer, { transfer: [picture.data.buffer] });
      return;
    }
    const prepared = prepare(picture, key);
    const answer: PrepareAnswer = { id, prepared };
    self.postMessage(answer, { transfer: [prepared.pixels.data.buffer, prepared.file.buffer] });
  } catch (error) {
    const answer: PrepareAnswer = {
      id,
      error: error instanceof Error ? error.message : String(error),
    };
    self.postMessage(answer);
  }
};
