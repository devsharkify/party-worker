import { join } from "node:path";
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import { describe, expect, it } from "vitest";
import {
  AI_LABEL_MIN_AREA,
  coverCrop,
  createTemplateSchema,
  DEFAULT_TEMPLATE,
  drawPoster,
  fitText,
  guessTextWidth,
  isAiLabelValid,
  LINE_HEIGHT,
  POSTER_SIZES,
  rayTriangles,
  resizeTemplate,
  TEMPLATE_PRESETS,
  videoDesignFilter,
  wholePictureBox,
  zonesToPaint,
  zoneText,
  type PosterContext,
  type TemplateZone,
} from "@pw/shared";

const person = { name: "Anil Kumar", designation: null, area: "Uppal", aiLabel: "AI-generated" };
const zone = (patch: Partial<TemplateZone>): TemplateZone => ({ id: "z", kind: "name", x: 0, y: 0, w: 1, h: 0.1, rotation: 0, ...patch });

/** Records what is painted, with letters half as wide as their size. */
function fakeContext() {
  const calls: { op: string; args: unknown[] }[] = [];
  const state = { font: "10px x" };
  const ctx = new Proxy(state as Record<string, unknown>, {
    get(target, op: string) {
      if (op === "measureText") return (text: string) => ({ width: text.length * parseFloat(String(target.font).split(" ").find((p) => p.endsWith("px"))!) * 0.5 });
      if (op === "createLinearGradient") return () => ({ addColorStop: () => undefined });
      if (op in target) return target[op];
      return (...args: unknown[]) => void calls.push({ op, args });
    },
  }) as unknown as PosterContext;
  return { ctx, texts: () => calls.filter((c) => c.op === "fillText").map((c) => c.args[0]), calls };
}

describe("AI label", () => {
  it("is added on top when a design has none", () => {
    const painted = zonesToPaint([zone({})]);
    const label = painted[painted.length - 1]!;
    expect(label.kind).toBe("ai_label");
    expect(isAiLabelValid(label)).toBe(true);
  });

  it("replaces a label that is too small or see-through", () => {
    const small = zone({ id: "small", kind: "ai_label", w: 0.5, h: 0.05 });
    const faint = zone({ id: "faint", kind: "ai_label", h: 0.2, opacity: 0.2 });
    for (const bad of [small, faint]) expect(zonesToPaint([bad]).map((z) => z.id)).toEqual(["ai-band"]);
  });

  it("keeps a valid label, moved to the front", () => {
    const label = zone({ id: "mine", kind: "ai_label", h: AI_LABEL_MIN_AREA });
    expect(zonesToPaint([label, zone({ id: "box", kind: "box" })]).map((z) => z.id)).toEqual(["box", "mine"]);
  });

  it("is drawn on every ready-made design", () => {
    for (const preset of TEMPLATE_PRESETS) {
      const { ctx, texts } = fakeContext();
      drawPoster(ctx, preset, person, {}, { fontFamily: "x" });
      expect(texts().at(-1), preset.name).toBe("AI-generated");
      expect(texts(), preset.name).toContain("Uppal");
    }
  });
});

describe("text fitting", () => {
  const widthAt = (text: string, size: number) => text.length * size * 0.5;

  it("keeps the full size when the text fits", () => {
    expect(fitText("Rani", 500, 100, 60, widthAt)).toEqual({ lines: ["Rani"], fontSize: 60 });
  });

  it("shrinks and wraps long names without cutting any word", () => {
    const name = "Venkata Satyanarayana Raghavendra Rao";
    const { lines, fontSize } = fitText(name, 300, 80, 66, widthAt);
    expect(lines.join(" ")).toBe(name);
    expect(lines.every((l) => widthAt(l, fontSize) <= 300)).toBe(true);
    expect(lines.length * fontSize * LINE_HEIGHT).toBeLessThanOrEqual(81);
  });

  it("guesses the width of a name on a phone close to the real one, and not too small", () => {
    GlobalFonts.registerFromPath(join(__dirname, "../assets/fonts/AnekTelugu-ExtraBold.ttf"), "Real width");
    const ctx = createCanvas(10, 10).getContext("2d");
    ctx.font = '800 100px "Real width"';
    const names = ["VENKATA NARASIMHA", "Mohammed Wajid", "Booth President", "వెంకట నరసింహ", "సూర్యాపేట", "మహబూబ్\u200cనగర్", "భూపాలపల్లి", "శ్రీనివాస్ రెడ్డి", "కృష్ణమూర్తి", "జూబ్లీహిల్స్ మండలం", "లక్ష్మీనారాయణ"];
    for (const name of names) {
      const ratio = guessTextWidth(name, 100) / ctx.measureText(name).width;
      expect(ratio, name).toBeGreaterThanOrEqual(1);
      expect(ratio, name).toBeLessThan(1.2);
    }
  });
});

describe("filling a design", () => {
  it("leaves out an empty designation together with its coloured box", () => {
    const { ctx, calls } = fakeContext();
    drawPoster(
      ctx,
      { canvasWidth: 100, canvasHeight: 100, zones: [zone({ kind: "designation", background: "#FF0000" })] },
      person,
      {},
      { fontFamily: "x", transparent: true },
    );
    // Only the AI band is filled.
    expect(calls.filter((c) => c.op === "fill")).toHaveLength(1);
  });

  it("uses fixed words for text parts and the worker's details for the rest", () => {
    expect(zoneText(zone({ kind: "text", text: " Jai Telangana " }), person)).toBe("Jai Telangana");
    expect(zoneText(zone({ kind: "booth" }), person)).toBe("Uppal");
    expect(zoneText(zone({ kind: "photo" }), person)).toBe("");
  });

  it("crops a wide picture from the middle instead of stretching it", () => {
    expect(coverCrop(200, 100, 50, 50)).toEqual({ sx: 50, sy: 0, sw: 100, sh: 100 });
  });
});

describe("leader flex banners", () => {
  const leaderZone = zone({ kind: "leader", h: 0.5 });
  const shape = { canvasWidth: 100, canvasHeight: 100, zones: [leaderZone] };
  const logo = { source: "logo", width: 10, height: 10 };
  const leader = { source: "leader", width: 10, height: 30 };
  const pictureDrawn = (pictures: object) => {
    const { ctx, calls } = fakeContext();
    drawPoster(ctx, shape, person, pictures, { fontFamily: "x", transparent: true });
    return calls.find((c) => c.op === "drawImage")!.args;
  };

  it("shows the party logo until HQ uploads the leader's photo", () => {
    expect(pictureDrawn({ logo })[0]).toBe("logo");
    expect(pictureDrawn({ logo, leader })[0]).toBe("leader");
  });

  it("keeps the head when a tall portrait is cropped", () => {
    const [, , top, , height] = pictureDrawn({ leader }) as number[];
    expect(top).toBeLessThan((30 - height!) * 0.2);
  });

  it("draws the outline under the letters", () => {
    const { ctx, calls } = fakeContext();
    drawPoster(ctx, { ...shape, zones: [zone({ strokeColor: "#000000", strokeWidth: 4 })] }, person, {}, { fontFamily: "x" });
    const text = calls.filter((c) => c.args[0] === "Anil Kumar").map((c) => c.op);
    expect(text).toEqual(["strokeText", "fillText"]);
  });

  it("starts every sun ray at the bottom middle", () => {
    expect(rayTriangles(100, 40).every(([first]) => first![0] === 50 && first![1] === 40)).toBe(true);
  });
});

describe("HQ's picture behind the design", () => {
  it("fills the canvas when the shape is close", () => {
    expect(wholePictureBox(1080, 1920, 1080, 1920)).toBeNull();
    expect(wholePictureBox(1080, 1800, 1080, 1920)).toBeNull();
  });

  it("shows a wide video whole, above the banner", () => {
    const box = wholePictureBox(1920, 1080, 1080, 1920)!;
    expect(box.w).toBe(1080);
    expect(box.y + box.h).toBeLessThan(1920 * 0.59);
  });
});

describe("a window for the video", () => {
  const news = TEMPLATE_PRESETS.find((p) => p.id === "news-reel")!;
  const background = { source: "clip", width: 1080, height: 1920 };

  it("shows the headline, with the first line in its own colour", () => {
    const { ctx, texts } = fakeContext();
    drawPoster(ctx, news, { ...person, title: "Press meet" }, {}, { fontFamily: "x" });
    expect(texts()).toContain("Press meet");
  });

  it("is cut out only when the design is laid over a video", () => {
    const paint = (transparent: boolean) => {
      const { ctx, calls } = fakeContext();
      drawPoster(ctx, news, person, transparent ? {} : { background }, { fontFamily: "x", transparent });
      return { cut: ctx.globalCompositeOperation, pictures: calls.filter((c) => c.op === "drawImage").length };
    };
    expect(paint(true).cut).toBe("destination-out");
    expect(paint(false).pictures).toBe(1);
  });

  it("keeps the AI label in front of the video", () => {
    const kinds = zonesToPaint([zone({ kind: "media", h: 1, rotation: 20 }), zone({ kind: "box" })]).map((z) => z.kind);
    expect(kinds).toEqual(["box", "media", "ai_label"]);
    const covering = { ...news, zones: [zone({ kind: "media", h: 1 })] };
    expect(videoDesignFilter(covering)).toContain("[label]overlay");
    expect(videoDesignFilter(news)).not.toContain("[label]overlay");
  });
});

describe("saving a design", () => {
  it("accepts every ready-made design", () => {
    for (const { name, canvasWidth, canvasHeight, zones } of TEMPLATE_PRESETS) {
      expect(createTemplateSchema.safeParse({ name, canvasWidth, canvasHeight, zones }).success, name).toBe(true);
    }
  });

  it("still accepts a design saved by the old designer", () => {
    const old = { name: "Old", zones: [{ id: "a", kind: "photo", x: 0, y: 0, w: 0.2, h: 0.2, shape: "circle" }] };
    expect(createTemplateSchema.parse(old)).toMatchObject({ canvasWidth: 1080, canvasHeight: 1920 });
  });

  it("refuses bad colours, huge canvases and too many parts", () => {
    const save = (patch: object) => createTemplateSchema.safeParse({ name: "x", zones: [zone({})], ...patch }).success;
    expect(save({ zones: [zone({ color: "red;}" })] })).toBe(false);
    expect(save({ canvasWidth: 20000 })).toBe(false);
    expect(save({ zones: Array.from({ length: 41 }, () => zone({})) })).toBe(false);
  });
});

describe("reel, post and square sizes", () => {
  const cases = TEMPLATE_PRESETS.flatMap((preset) => POSTER_SIZES.map((size) => [preset.id, size.id, preset, size] as const));

  it.each(cases)("%s fits %s", (_preset, _size, preset, size) => {
    const design = resizeTemplate(preset, size);
    expect(() => createTemplateSchema.parse({ ...design, name: "x" })).not.toThrow();
    // The plain news reel follows a card that has only words around the video.
    expect(design.zones.some((z) => z.kind === "leader")).toBe(preset.id !== "news-reel");
    for (const z of design.zones) {
      expect(z.x + z.w).toBeLessThanOrEqual(1.0001);
      expect(z.y + z.h).toBeLessThanOrEqual(1.0001);
      if (z.shape === "circle") expect((z.w * size.canvasWidth) / (z.h * size.canvasHeight)).toBeCloseTo(1, 1);
    }
  });

  it.each(cases.filter(([id]) => id.startsWith("news-reel")))("%s in %s keeps the words clear of the video", (_preset, _size, preset, size) => {
    const design = resizeTemplate(preset, size);
    const media = design.zones.find((z) => z.kind === "media")!;
    expect(media.h).toBeGreaterThan(0.35);
    for (const z of design.zones.filter((z) => z.kind !== "media" && z.h < 0.6)) {
      expect(z.y + z.h <= media.y + 1e-6 || z.y >= media.y + media.h - 1e-6, z.kind).toBe(true);
    }
  });

  it.each(cases)("%s in %s keeps the video visible", (_preset, _size, preset, size) => {
    const design = resizeTemplate(preset, size);
    const strips = design.zones.filter((z) => z.kind === "box" && z.background && !z.fade && z.w > 0.5 && z.h < 0.6);
    expect(strips.reduce((sum, z) => sum + z.h, 0)).toBeLessThan(0.27);
    for (const z of strips) expect(z.h).toBeLessThan(0.15);
  });

  it("uses the blue leader flex when a post has no design", () => {
    expect(DEFAULT_TEMPLATE.id).toBe("flex-blue");
    expect(TEMPLATE_PRESETS[0]).toBe(DEFAULT_TEMPLATE);
    expect(new Set(TEMPLATE_PRESETS.map((p) => p.id)).size).toBe(11);
  });

  it("leaves a design alone when it already has the size", () => {
    const preset = TEMPLATE_PRESETS[0]!;
    expect(resizeTemplate(preset, preset)).toBe(preset);
  });
});
