/// <reference lib="webworker" />
import { scanPhoto } from "./scanPhoto";
import type { ScanPixels, ScanStyle } from "./scanPhoto";

/** Makes photos of pages into scans, away from the window so that it stays smooth. */

export interface ScanRequest {
  id: number;
  pixels: ScanPixels;
  style: ScanStyle;
}

export type ScanAnswer = { id: number; pixels: ScanPixels } | { id: number; error: string };

self.onmessage = ({ data: { id, pixels, style } }: MessageEvent<ScanRequest>) => {
  try {
    const scanned = scanPhoto(pixels, style);
    const answer: ScanAnswer = { id, pixels: scanned };
    self.postMessage(answer, { transfer: [scanned.data.buffer] });
  } catch (error) {
    const answer: ScanAnswer = {
      id,
      error: error instanceof Error ? error.message : String(error),
    };
    self.postMessage(answer);
  }
};
