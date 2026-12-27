import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type Konva from 'konva';
import { useExport } from '../useExport';

// Where the browser measures glyphs, a free mode export keeps each text's
// letters whole as measured (tails, accents, italic overhangs drawn outside
// Konva's box), whatever the font and the distance to a photo's edge, and
// adds no strip where the letters stay inside the photo.
// The stand-in Text node answers what Konva.Text does: its lines, its font's
// metrics (measureSize, fractions of the font size per font below) and its
// transform. jsdom has no TextMetrics: it is stubbed, as a browser has it.
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false },
}));

interface Box { x: number; y: number; width: number; height: number }

// A font's box (Konva lays the baseline out from it) as fractions of the size.
const FONTS = {
  Arial: { ascent: 0.905, descent: 0.212 },
  'Comic Sans MS': { ascent: 1.102, descent: 0.287 },
  'Times New Roman': { ascent: 0.891, descent: 0.216 },
  Impact: { ascent: 1.007, descent: 0.21 },
};

// A line's ink as fractions of the font size: above and below the baseline,
// and past the end of its advance (italic letters lean out of it).
interface Ink { above: number; below: number; past?: number }

const image = (box: Box) => ({
  getClassName: () => 'Image',
  visible: () => true,
  getClientRect: () => ({ ...box }),
});

function text(box: Box, words: string, family: keyof typeof FONTS, fontSize: number, ink: Ink) {
  const font = FONTS[family];
  return {
    getClassName: () => 'Text',
    visible: () => true,
    getClientRect: () => ({ ...box }),
    text: () => words,
    fontSize: () => fontSize,
    fontFamily: () => family,
    padding: () => 0,
    lineHeight: () => 1,
    align: () => 'left',
    verticalAlign: () => 'top',
    getWidth: () => box.width,
    getHeight: () => box.height,
    getAbsoluteScale: () => ({ x: 1, y: 1 }),
    textArr: [{ text: words, width: box.width, lastInParagraph: true }],
    getAbsoluteTransform: () => ({
      point: (p: { x: number; y: number }) => ({ x: p.x + box.x, y: p.y + box.y }),
    }),
    measureSize: (s: string) =>
      s === 'M'
        ? {
            fontBoundingBoxAscent: font.ascent * fontSize,
            fontBoundingBoxDescent: font.descent * fontSize,
          }
        : {
            fontBoundingBoxAscent: font.ascent * fontSize,
            fontBoundingBoxDescent: font.descent * fontSize,
            actualBoundingBoxAscent: ink.above * fontSize,
            actualBoundingBoxDescent: ink.below * fontSize,
            actualBoundingBoxLeft: 0,
            actualBoundingBoxRight: box.width + (ink.past ?? 0) * fontSize,
            width: box.width,
          },
  };
}

// Where Konva puts the first line's baseline in the text's box.
const baseline = (family: keyof typeof FONTS, fontSize: number) =>
  ((FONTS[family].ascent - FONTS[family].descent) / 2) * fontSize + fontSize / 2;

async function exportOn(nodes: object[]): Promise<Box> {
  const toDataURL = vi.fn(() => 'data:image/png;base64,QUJD');
  const stage = { toDataURL, find: () => nodes, width: () => 1080, height: () => 1080 };
  const { result } = renderHook(() =>
    useExport({
      stageRef: { current: stage as unknown as Konva.Stage },
      canvasSize: { width: 1080, height: 1080 },
      gridMode: 'free',
      selectedId: null,
      setSelectedId: vi.fn(),
      setToast: vi.fn(),
      t: (key: string) => key,
    }),
  );
  await act(async () => {
    await result.current.handleExport();
  });
  await waitFor(() => expect(toDataURL).toHaveBeenCalledTimes(1), { timeout: 3000 });
  return toDataURL.mock.calls[0][0] as unknown as Box;
}

const bottom = (r: Box) => r.y + r.height;
const right = (r: Box) => r.x + r.width;

beforeEach(() => {
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  // A browser's TextMetrics: glyph bounds on its prototype.
  class FakeTextMetrics {}
  Object.defineProperty(FakeTextMetrics.prototype, 'actualBoundingBoxAscent', { get: () => 0 });
  vi.stubGlobal('TextMetrics', FakeTextMetrics);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const photo = { x: 340, y: 300, width: 400, height: 400 };

describe('useExport, a text kept as its letters are measured', () => {
  it('cuts the export to the photo for HELLO in Arial 64, 4 px inside its bottom', async () => {
    const box = { x: 400, y: 632, width: 200, height: 64 };
    const rect = await exportOn([image(photo), text(box, 'HELLO', 'Arial', 64, { above: 0.716, below: 0 })]);
    expect({ x: rect.x, y: rect.y, width: rect.width, height: rect.height }).toEqual(photo);
  }, 10000);

  it('keeps the tails of gjpqy in Arial 64, its box on the photo bottom', async () => {
    const box = { x: 400, y: 636, width: 200, height: 64 };
    const rect = await exportOn([image(photo), text(box, 'gjpqy', 'Arial', 64, { above: 0.75, below: 0.21 })]);
    expect(bottom(rect)).toBeGreaterThanOrEqual(box.y + baseline('Arial', 64) + 0.21 * 64);
    expect(rect.y).toBe(photo.y);
  }, 10000);

  it('keeps the accents of ÉÀÔ in Arial 64, its box on the photo top', async () => {
    const box = { x: 400, y: 300, width: 200, height: 64 };
    const rect = await exportOn([image(photo), text(box, 'ÉÀÔ', 'Arial', 64, { above: 0.93, below: 0 })]);
    expect(rect.y).toBeLessThanOrEqual(box.y + baseline('Arial', 64) - 0.93 * 64);
    expect(bottom(rect)).toBe(bottom(photo));
  }, 10000);

  it('keeps the tails of gjpqy in Comic Sans MS 64, 4 px inside the photo bottom', async () => {
    const box = { x: 400, y: 632, width: 200, height: 64 };
    const rect = await exportOn([
      image(photo),
      text(box, 'gjpqy', 'Comic Sans MS', 64, { above: 0.78, below: 0.27 }),
    ]);
    expect(bottom(rect)).toBeGreaterThanOrEqual(box.y + baseline('Comic Sans MS', 64) + 0.27 * 64);
  }, 10000);

  it('keeps the accents of ÉÀÔ in Comic Sans MS 64, 4 px inside the photo top', async () => {
    const box = { x: 400, y: 304, width: 200, height: 64 };
    const rect = await exportOn([
      image(photo),
      text(box, 'ÉÀÔ', 'Comic Sans MS', 64, { above: 1.0, below: 0 }),
    ]);
    expect(rect.y).toBeLessThanOrEqual(box.y + baseline('Comic Sans MS', 64) - 1.0 * 64);
  }, 10000);

  it('keeps an italic letter leaning out, Times New Roman italic 48, 4 px inside the photo right', async () => {
    const box = { x: 436, y: 500, width: 300, height: 48 };
    const rect = await exportOn([
      image(photo),
      text(box, 'fÉgjpqyf', 'Times New Roman', 48, { above: 0.9, below: 0.22, past: 0.2 }),
    ]);
    expect(right(rect)).toBeGreaterThanOrEqual(right(box) + 0.2 * 48);
    expect(rect.y).toBe(photo.y);
    expect(bottom(rect)).toBe(bottom(photo));
  }, 10000);

  it('keeps the tails of a text beside a photo, its box level with the photo bottom', async () => {
    const box = { x: 760, y: 636, width: 200, height: 64 };
    const rect = await exportOn([image(photo), text(box, 'gjpqy', 'Arial', 64, { above: 0.75, below: 0.21 })]);
    expect(bottom(rect)).toBeGreaterThanOrEqual(box.y + baseline('Arial', 64) + 0.21 * 64);
    expect(right(rect)).toBeGreaterThanOrEqual(right(box));
  }, 10000);
});

// The export draws a text at pixelRatio 2: some fonts' glyphs are then taller
// than twice their height measured at the size on screen (hinting). A canvas
// context measures them at the export's size: it is stubbed here, its ink
// `grow` export pixels taller above and below than the text's own measure.
// `right`, where given, is the line's ink right of its start at that size.
function stubCanvas(ink: Ink, grow: number, right?: (size: number) => number) {
  const ctx = {
    font: '',
    measureText(s: string) {
      const size = Number(/(\d+(?:\.\d+)?)px/.exec(this.font)?.[1] ?? NaN);
      return {
        width: s.length * size,
        actualBoundingBoxAscent: ink.above * size + grow,
        actualBoundingBoxDescent: ink.below * size + grow,
        actualBoundingBoxLeft: 0,
        actualBoundingBoxRight: right ? right(size) : s.length * size,
      };
    },
  };
  const create = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string, options?: ElementCreationOptions) =>
    tag === 'canvas'
      ? ({ getContext: () => ctx } as unknown as HTMLCanvasElement)
      : create(tag, options)) as typeof document.createElement);
  return ctx;
}

// A text whose context font Konva would give, for the export's own measure.
const withFont = (t: ReturnType<typeof text>, family: string, fontSize: number) => ({
  ...t,
  _getContextFont: () => `bold normal ${fontSize}px "${family}"`,
});

describe('useExport, a text measured at the size the export draws it', () => {
  it('keeps the ring of Å whole when the letters drawn at the export size are taller than measured', async () => {
    const ink = { above: 0.9, below: 0.21 };
    const fontSize = 37;
    // Measured at 37 px, the ring stands 2 px under the photo's top: with
    // its anti-aliased edge, still inside. Drawn at 74 px it is 3 export
    // pixels taller: 1.5 canvas pixels, 0.5 px under the photo's top.
    const base = baseline('Times New Roman', fontSize);
    const box = { x: 400, y: photo.y + 2 - base + ink.above * fontSize, width: 250, height: fontSize };
    const ctx = stubCanvas(ink, 3);
    const rect = await exportOn([
      image(photo),
      withFont(text(box, 'Ångström ÿ', 'Times New Roman', fontSize, ink), 'Times New Roman', fontSize),
    ]);
    expect(ctx.font).toBe(`bold normal ${fontSize * 2}px "Times New Roman"`);
    const drawnTop = box.y + base - (ink.above * fontSize * 2 + 3) / 2;
    expect(rect.y, 'the ring as drawn at the export size').toBeLessThanOrEqual(drawnTop);
  }, 10000);

  it('keeps the accents whole when the letters measure taller at the export size', async () => {
    // Measured at 37 px, the ring of Å stands 2 px under the photo's top;
    // drawn at 74 px it is 8 export pixels taller above: 4 canvas pixels,
    // 2 px past the photo's top, which only the export's measure sees.
    const ink = { above: 0.9, below: 0.21 };
    const fontSize = 37;
    const base = baseline('Times New Roman', fontSize);
    const box = { x: 400, y: photo.y + 2 - base + ink.above * fontSize, width: 250, height: fontSize };
    stubCanvas(ink, 8, (size) => box.width * (size / fontSize));
    const rect = await exportOn([
      image(photo),
      withFont(text(box, 'Ångström ÿ', 'Times New Roman', fontSize, ink), 'Times New Roman', fontSize),
    ]);
    const drawnTop = box.y + base - (ink.above * fontSize * 2 + 8) / 2;
    expect(drawnTop).toBeLessThan(photo.y);
    expect(rect.y, 'the ring as drawn at the export size').toBeLessThanOrEqual(drawnTop);
    expect(right(rect), 'no strip right of the photo').toBe(right(photo));
  }, 10000);

  it('keeps the last letter whole when the letters measure wider at the size on screen', async () => {
    // The export draws the letters with the spacing of the size on screen,
    // rounded to whole pixels by the browser: the measure at the export's
    // size, brought back, ends at the box's right, 3 px inside the photo,
    // while the letters as measured on screen lean 4.7 px past it.
    const ink = { above: 0.9, below: 0.22, past: 0.1 };
    const fontSize = 47;
    const box = { x: 437, y: 480, width: 300, height: fontSize };
    stubCanvas(ink, 0, (size) => box.width * (size / fontSize));
    const rect = await exportOn([
      image(photo),
      withFont(text(box, 'fÉgjpqyf', 'Times New Roman', fontSize, ink), 'Times New Roman', fontSize),
    ]);
    expect(right(rect), 'the last f as measured on screen').toBeGreaterThanOrEqual(right(box) + 0.1 * fontSize);
    expect(rect.y).toBe(photo.y);
    expect(bottom(rect)).toBe(bottom(photo));
  }, 10000);

  it('still cuts the export to the photo for HELLO in Arial 64, 4 px inside its bottom', async () => {
    const ink = { above: 0.716, below: 0 };
    stubCanvas(ink, 1);
    const box = { x: 400, y: 632, width: 200, height: 64 };
    const rect = await exportOn([image(photo), withFont(text(box, 'HELLO', 'Arial', 64, ink), 'Arial', 64)]);
    expect({ x: rect.x, y: rect.y, width: rect.width, height: rect.height }).toEqual(photo);
  }, 10000);
});

describe('useExport, a margin where a measured text goes past the photos', () => {
  it('keeps a quarter of the font size under and beside "Happy birthday" in Arial 120 below a photo', async () => {
    const ink = { above: 0.75, below: 0.21 };
    const box = { x: 140, y: 720, width: 800, height: 120 };
    const rect = await exportOn([image(photo), text(box, 'Happy birthday', 'Arial', 120, ink)]);
    const letters = box.y + baseline('Arial', 120) + ink.below * 120;
    expect(bottom(rect), 'margin under the tails').toBeGreaterThanOrEqual(bottom(box) + 0.25 * 120);
    expect(bottom(rect) - letters, 'margin under the tails').toBeGreaterThanOrEqual(16);
    expect(rect.x, 'margin left of the text').toBeLessThanOrEqual(box.x - 0.25 * 120);
    expect(right(rect), 'margin right of the text').toBeGreaterThanOrEqual(right(box) + 0.25 * 120);
    expect(rect.y, 'no strip above the photo').toBe(photo.y);
  }, 10000);

  it('keeps a quarter of the font size above a text whose accents go past the photo top', async () => {
    const ink = { above: 0.93, below: 0 };
    const box = { x: 400, y: 300, width: 200, height: 64 };
    const rect = await exportOn([image(photo), text(box, 'ÉÀÔ', 'Arial', 64, ink)]);
    expect(rect.y).toBeLessThanOrEqual(box.y - 0.25 * 64);
    expect(bottom(rect)).toBe(bottom(photo));
  }, 10000);
});
