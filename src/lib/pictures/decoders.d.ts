declare module "utif2" {
  /** One picture of a TIFF file, with its tags by number: `t256` is the width. */
  export interface Ifd {
    [tag: `t${number}`]: Array<number | string> | undefined;
    subIFD?: Ifd[];
    width: number;
    height: number;
    data?: Uint8Array;
  }
  const UTIF: {
    decode(file: ArrayBuffer): Ifd[];
    decodeImage(file: ArrayBuffer, picture: Ifd, all: Ifd[]): void;
    toRGBA8(picture: Ifd): Uint8Array;
  };
  export default UTIF;
}

declare module "libheif-js/libheif-wasm/libheif-bundle.mjs" {
  export interface HeifImage {
    get_width(): number;
    get_height(): number;
    is_primary(): boolean;
    display(
      into: { data: Uint8ClampedArray; width: number; height: number },
      done: (filled: { data: Uint8ClampedArray } | null) => void,
    ): void;
    free(): void;
  }
  export default function start(): {
    ready?: Promise<unknown>;
    HeifDecoder: new () => { decode(bytes: Uint8Array): HeifImage[] };
  };
}
