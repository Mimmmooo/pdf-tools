import { describe, expect, it } from "vitest";
import { banglaFromDrawingOrder, banglaInTypingOrder } from "../src/lib/scripts";

describe("Bangla read in drawing order", () => {
  it("puts vowel signs drawn first after their letters", () => {
    expect(banglaInTypingOrder("িক")).toBe("কি");
    expect(banglaInTypingOrder("আিম বাংলায় িলিখ")).toBe("আমি বাংলায় লিখি");
    expect(banglaInTypingOrder("েদশ")).toBe("দেশ");
    expect(banglaInTypingOrder("ৈতির")).toBe("তৈরি");
  });

  it("moves signs past joined letters and makes ো and ৌ whole", () => {
    expect(banglaInTypingOrder("েক্ষত্র")).toBe("ক্ষেত্র");
    expect(banglaInTypingOrder("েকান")).toBe("কোন");
    expect(banglaInTypingOrder("েকৗশল")).toBe("কৌশল");
    expect(banglaInTypingOrder("প্রেত্যক")).toBe("প্রেত্যক");
  });

  it("leaves text in typing order alone", () => {
    for (const text of [
      "আমি বাংলায় লিখি",
      "দেশের মানুষ",
      "কৌশল প্রত্যেক কোন",
      "Hello",
      "ক্ষেত্র",
    ]) {
      expect(banglaInTypingOrder(text)).toBe(text);
    }
  });

  it("can read a word as drawn when nothing shows that it is", () => {
    expect(banglaFromDrawingOrder("প্রেত্যক")).toBe("প্রত্যেক");
    expect(banglaFromDrawingOrder("প্রিতিদন")).toBe("প্রতিদিন");
  });
});
