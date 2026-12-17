import { describe, expect, it } from "vitest";
import { baseName, extensionOf, inputKind, pageFileName } from "../src/lib/convert/formats";

describe("convert formats", () => {
  it("sorts files into images, Office documents and PDFs", () => {
    expect(inputKind("Report.DOCX")).toBe("office");
    expect(inputKind("slides.key")).toBe("office");
    expect(inputKind("photo.JPeG")).toBe("image");
    expect(inputKind("scan.pdf")).toBe("pdf");
    expect(inputKind("setup.exe")).toBe("unsupported");
    expect(inputKind("README")).toBe("unsupported");
  });

  it("names outputs", () => {
    expect(extensionOf("a.b/c.tar.GZ")).toBe("gz");
    expect(baseName("Quarterly report.final.pdf")).toBe("Quarterly report.final");
    expect(baseName(".pdf")).toBe("document");
    expect(pageFileName("deck", 0, 12, "png")).toBe("deck-page-01.png");
    expect(pageFileName("deck", 8, 9, "jpg")).toBe("deck-page-9.jpg");
  });
});
