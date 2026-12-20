import { create } from "zustand";
import type { KeptWork } from "../lib/work/pack";

interface WorkState {
  /** Everything kept on this computer, for open and closed PDFs. */
  works: KeptWork[];
  /** Documents whose latest changes could not be kept. */
  failed: string[];
  /** Names of PDFs whose changes were brought back, until the message is dismissed. */
  restored: string[];
}

export const useWorkStore = create<WorkState>()(() => ({ works: [], failed: [], restored: [] }));
