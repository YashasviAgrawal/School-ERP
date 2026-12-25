import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { embedFonts, fit, printable, scriptRuns, wrap } from "../src/files/pdf-kit";

const glyphs = (hex: string) => hex.replace(/[<>]/g, "").match(/.{4}/g) ?? [];

describe("the PDF typeface", () => {
  it("splits text into Hindi and other stretches, keeping spaces and digits where they are", () => {
    expect(scriptRuns("Issued by विद्या मंदिर, Class 6 अ.")).toEqual(["Issued by ", "विद्या मंदिर, ", "Class 6 ", "अ."]);
    expect(scriptRuns("2026-27")).toEqual(["2026-27"]);
    expect(scriptRuns("")).toEqual([]);
  });

  it("shapes Hindi the same after English as on its own: conjuncts, the i-matra and the reph", async () => {
    const doc = await PDFDocument.create();
    const { regular, bold } = await embedFonts(doc);
    for (const font of [regular, bold]) {
      for (const word of ["विद्या", "मंदिर", "प्रार्थना", "राष्ट्र"]) {
        const alone = glyphs(font.encodeText(word).toString());
        const after = glyphs(font.encodeText(`Issued by ${word}`).toString());
        expect(after.slice(-alone.length), word).toEqual(alone);
      }
      // conjuncts are drawn as one glyph: fewer glyphs than letters
      for (const word of ["विद्या", "प्रार्थना", "राष्ट्र", "क्षमा"]) expect(glyphs(font.encodeText(word).toString()).length, word).toBeLessThan([...word].length);
    }
    // a whole document with Hindi saves and loads again
    const page = doc.addPage();
    page.drawText(printable("आरव गुप्ता, Class 6 A"), { x: 50, y: 700, size: 14, font: regular });
    expect((await PDFDocument.load(await doc.save())).getPageCount()).toBe(1);
  });

  it("shortens and wraps Hindi a whole syllable at a time", async () => {
    const doc = await PDFDocument.create();
    const { regular } = await embedFonts(doc);
    const long = "क्षत्रिय क्षत्रिय क्षत्रिय क्षत्रिय क्षत्रिय";
    const short = fit(long, regular, 12, 80);
    expect(short.endsWith("...")).toBe(true);
    expect(regular.widthOfTextAtSize(short, 12)).toBeLessThanOrEqual(80);
    // it stops between syllables: what follows the cut is a space or a new letter, never a matra, and the cut isn't on a virama
    const kept = short.replace(/\.\.\.$/, "");
    expect(long.startsWith(kept)).toBe(true);
    expect(kept).not.toMatch(/\u094d$/);
    expect(long.slice(kept.length)).not.toMatch(/^\p{M}/u);
    expect(new Intl.Segmenter("hi", { granularity: "grapheme" }).segment(long).containing(0)?.segment).toBe("क्ष");
    const lines = wrap("प्रश्न 1. निम्नलिखित शब्दों के अर्थ लिखिए: क्षमा, त्रुटि, श्रद्धा, प्रार्थना।", regular, 12, 150);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join(" ")).toBe("प्रश्न 1. निम्नलिखित शब्दों के अर्थ लिखिए: क्षमा, त्रुटि, श्रद्धा, प्रार्थना।");
  });
});
