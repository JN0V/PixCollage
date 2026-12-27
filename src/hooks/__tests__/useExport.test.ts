import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type Konva from 'konva';
import { useExport, freeExportRatio } from '../useExport';

// The export is run through its hook, on a stand-in for the Konva stage
// (jsdom draws no canvas). The stage holds the nodes a scenario's Given
// places, each with its class (Image for photos and stickers, Text for
// texts and emojis) and its box on the canvas. Its find answers as
// Konva's does: a selector of class names, comma-separated, or a
// function each node is passed to. toDataURL is spied: the rectangle it
// receives is the part of the canvas the saved image holds.
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false },
}));

interface Box { x: number; y: number; width: number; height: number }

function fakeNode(className: 'Image' | 'Text', box: Box) {
  return {
    className,
    getClassName: () => className,
    getType: () => 'Shape',
    visible: () => true,
    isVisible: () => true,
    name: () => '',
    id: () => '',
    getClientRect: () => ({ ...box }),
  };
}

type FakeNode = ReturnType<typeof fakeNode>;

function fakeStage(nodes: FakeNode[]) {
  const toDataURL = vi.fn(() => 'data:image/png;base64,QUJD');
  const find = (selector: string | ((node: FakeNode) => boolean)) => {
    if (typeof selector === 'function') return nodes.filter((n) => selector(n));
    const classes = selector.split(',').map((s) => s.trim());
    return nodes.filter((n) => classes.includes(n.className));
  };
  const stage = {
    toDataURL,
    find,
    width: () => 1080,
    height: () => 1080,
  };
  return { stage, toDataURL };
}

// Runs one export on the stage, in the given mode, and returns the
// rectangle the saved image was cut to.
async function exportOn(nodes: FakeNode[], gridMode: 'free' | 'grid') {
  const { stage, toDataURL } = fakeStage(nodes);
  const stageRef = { current: stage as unknown as Konva.Stage };
  const { result } = renderHook(() =>
    useExport({
      stageRef,
      canvasSize: { width: 1080, height: 1080 },
      gridMode,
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
  // The export ends on a timer: none may outlive the test.
  await waitFor(() => expect(result.current.isExporting).toBe(false), { timeout: 3000 });
  return toDataURL.mock.calls[0][0] as unknown as Box;
}

function expectHolds(rect: Box, box: Box, what: string) {
  expect(rect.x, `${what}: left edge`).toBeLessThanOrEqual(box.x);
  expect(rect.y, `${what}: top edge`).toBeLessThanOrEqual(box.y);
  expect(rect.x + rect.width, `${what}: right edge`).toBeGreaterThanOrEqual(box.x + box.width);
  expect(rect.y + rect.height, `${what}: bottom edge`).toBeGreaterThanOrEqual(box.y + box.height);
}

beforeEach(() => {
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useExport', () => {
  // Text beside a photo
  // Given a photo in the middle and a text above it, When I export in
  // free mode, Then the saved image holds both.
  // Clauses: a photo in the middle (an Image node, 340,400 400×300); a
  // text above it (a Text node, 390,250 300×60, outside the photo's
  // box); free mode (gridMode 'free'); the saved image holds the photo
  // (its four edges inside the rectangle toDataURL receives) and the
  // text (its four edges inside it too).
  // Cheapest wrong change: keep asking for Image nodes alone; the text's
  // top edge falls outside and the test fails. Padding or exporting the
  // whole canvas is not refused: the Then asks only that both are held.
  it('holds a text placed above the photo in a free mode export', async () => {
    const photo = { x: 340, y: 400, width: 400, height: 300 };
    const title = { x: 390, y: 250, width: 300, height: 60 };

    const rect = await exportOn([fakeNode('Image', photo), fakeNode('Text', title)], 'free');

    expectHolds(rect, title, 'the text');
    expectHolds(rect, photo, 'the photo');
  }, 10000);

  // Emoji and sticker
  // Given an emoji and a sticker placed outside the photos' box, When I
  // export, Then both are in the image.
  // Clauses: photos (two Image nodes, 300,300 to 700,600); an emoji (a
  // Text node, at 100,120, left of and above the photos); a sticker (an
  // Image node, as the sticker element draws it, at 800,750, right of
  // and below the photos); both held (each one's four edges inside the
  // rectangle toDataURL receives), the photos too.
  // Cheapest wrong change: add Text nodes but drop stickers, or the
  // reverse; either one's box falls outside and the test fails.
  it('holds an emoji and a sticker placed outside the photos', async () => {
    const photoA = { x: 300, y: 300, width: 200, height: 300 };
    const photoB = { x: 500, y: 300, width: 200, height: 300 };
    const emoji = { x: 100, y: 120, width: 64, height: 64 };
    const sticker = { x: 800, y: 750, width: 150, height: 150 };

    const rect = await exportOn(
      [
        fakeNode('Image', photoA),
        fakeNode('Image', photoB),
        fakeNode('Text', emoji),
        fakeNode('Image', sticker),
      ],
      'free',
    );

    expectHolds(rect, emoji, 'the emoji');
    expectHolds(rect, sticker, 'the sticker');
    expectHolds(rect, photoA, 'the first photo');
    expectHolds(rect, photoB, 'the second photo');
  }, 10000);

  // Photos only
  // Given two photos and nothing else, When I export, Then the image is
  // cut to the two photos, as today.
  // Clauses: two photos (Image nodes, 200,300 300×200 and 550,350
  // 250×400); nothing else (no Text node); free mode; cut to the two
  // photos: the rectangle is exactly their union, x 200, y 300, width
  // 600, height 450, no margin and not the whole canvas.
  // Cheapest wrong change: export the whole canvas, or add a margin;
  // each fails the exact rectangle.
  it('cuts an export of two photos alone to the two photos', async () => {
    const rect = await exportOn(
      [
        fakeNode('Image', { x: 200, y: 300, width: 300, height: 200 }),
        fakeNode('Image', { x: 550, y: 350, width: 250, height: 400 }),
      ],
      'free',
    );

    expect(rect).toMatchObject({ x: 200, y: 300, width: 600, height: 450 });
  }, 10000);

  // Grid mode
  // Given a grid collage, When I export, Then the image is the whole
  // canvas, as today.
  // Clauses: a grid collage (gridMode 'grid', a photo and a text on the
  // stage, the text off the photo); the whole canvas: the rectangle is
  // exactly x 0, y 0, 1080×1080, the canvas size, not cut to content.
  // Cheapest wrong change: crop to content in grid mode as well; the
  // exact rectangle fails.
  it('exports the whole canvas in grid mode', async () => {
    const rect = await exportOn(
      [
        fakeNode('Image', { x: 0, y: 0, width: 540, height: 540 }),
        fakeNode('Text', { x: 600, y: 700, width: 200, height: 50 }),
      ],
      'grid',
    );

    expect(rect).toMatchObject({ x: 0, y: 0, width: 1080, height: 1080 });
  }, 10000);
});

// A text node as Konva gives it: its client box one font size high
// (lineHeight 1, no padding, no scale), with the getters a Konva Text
// answers, so the export may read its font size or its words.
function fakeText(words: string, fontSize: number, box: Box) {
  return {
    ...fakeNode('Text', box),
    text: () => words,
    fontSize: () => fontSize,
    fontFamily: () => 'Arial',
    lineHeight: () => 1,
    padding: () => 0,
    width: () => box.width,
    height: () => box.height,
    getAbsoluteScale: () => ({ x: 1, y: 1 }),
  };
}

// The rectangle given to toDataURL, read as Konva reads it: a side not
// given is the canvas's own.
function asCanvasRect(rect: Partial<Box>): Box {
  return {
    x: rect.x ?? 0,
    y: rect.y ?? 0,
    width: rect.width ?? 1080,
    height: rect.height ?? 1080,
  };
}

function expectInsideCanvas(rect: Box) {
  expect(rect.x, 'left edge within the canvas').toBeGreaterThanOrEqual(0);
  expect(rect.y, 'top edge within the canvas').toBeGreaterThanOrEqual(0);
  expect(rect.x + rect.width, 'right edge within the canvas').toBeLessThanOrEqual(1080);
  expect(rect.y + rect.height, 'bottom edge within the canvas').toBeLessThanOrEqual(1080);
}

describe('useExport, the letters drawn outside a text box', () => {
  // Tails at the bottom
  // Given a photo and a text "Happy birthday" below it, When I export in
  // free mode, Then no part of a letter is cut.
  // Clauses: a photo (an Image node, 300,200 400×300); a text "Happy
  // birthday" below it (a Text node, a large title, font size 200, its
  // Konva box 150,600 800×200: one font size high, the bottom of the
  // content at 800, 280 px from the canvas's bottom edge); free mode
  // (gridMode 'free'); no letter cut: the tails of p and y hang below
  // the box by a share of the font size, so the rectangle's bottom goes
  // past the text box's bottom by at least a tenth of the font size
  // (20 px here); the text and the photo held whole; the rectangle
  // never past the canvas.
  // Cheapest wrong change: keep the box as Konva gives it, add one
  // pixel, or add a fixed margin (10 px) whatever the font size; the
  // bottom margin assertion fails on each.
  it('goes past the bottom of a text below the photo so its tails are kept', async () => {
    const photo = { x: 300, y: 200, width: 400, height: 300 };
    const title = { x: 150, y: 600, width: 800, height: 200 };

    const rect = asCanvasRect(
      await exportOn([fakeNode('Image', photo), fakeText('Happy birthday', 200, title)], 'free'),
    );

    expect(rect.y + rect.height, 'bottom edge past the text box').toBeGreaterThanOrEqual(
      title.y + title.height + 20,
    );
    expectHolds(rect, title, 'the text');
    expectHolds(rect, photo, 'the photo');
    expectInsideCanvas(rect);
  }, 10000);

  // Accents at the top
  // Given a photo and a text "ÉTÉ À LA MER" above it, When I export,
  // Then no part of an accent is cut.
  // Clauses: a photo (an Image node, 300,500 400×300); a text "ÉTÉ À LA
  // MER" above it (a Text node, a large title, font size 200, its Konva
  // box 150,250 800×200, the top of the content, 250 px from the
  // canvas's top edge); free mode; no accent cut: the accents stand
  // above the box by a share of the font size, so the rectangle's top
  // goes above the text box's top by at least a tenth of the font size
  // (20 px here); the text and the photo held whole; the rectangle
  // never past the canvas.
  // Cheapest wrong change: grow the box only downward (for the tails),
  // or by a fixed margin (10 px) whatever the font size; the top margin
  // assertion fails on each.
  it('goes past the top of a text above the photo so its accents are kept', async () => {
    const photo = { x: 300, y: 500, width: 400, height: 300 };
    const title = { x: 150, y: 250, width: 800, height: 200 };

    const rect = asCanvasRect(
      await exportOn([fakeNode('Image', photo), fakeText('ÉTÉ À LA MER', 200, title)], 'free'),
    );

    expect(rect.y, 'top edge above the text box').toBeLessThanOrEqual(title.y - 20);
    expectHolds(rect, title, 'the text');
    expectHolds(rect, photo, 'the photo');
    expectInsideCanvas(rect);
  }, 10000);

  // No photo
  // Given a canvas with only a text, When I export in free mode, Then
  // the saved image is the whole canvas.
  // Clauses: only a text (one Text node, "Bonjour", font size 60, box
  // 400,500 300×60, in the middle; no Image node: no photo nor
  // sticker); free mode; the whole canvas: the rectangle toDataURL
  // receives, a side not given read as the canvas's own, is exactly
  // 0,0 1080×1080. Giving no rectangle and giving the whole canvas's
  // are both accepted.
  // Cheapest wrong change: crop to the text, padded; the exact whole
  // canvas fails.
  it('saves the whole canvas when it holds a text and no photo', async () => {
    const rect = asCanvasRect(
      await exportOn([fakeText('Bonjour', 60, { x: 400, y: 500, width: 300, height: 60 })], 'free'),
    );

    expect(rect).toEqual({ x: 0, y: 0, width: 1080, height: 1080 });
  }, 10000);
});

// The pixelRatio given to toDataURL: in free mode, the larger of 2 and
// 2160 ÷ the longest side of the rectangle saved; in grid mode, 2.
describe('useExport, the pixel ratio', () => {
  const ratioOf = async (nodes: FakeNode[], gridMode: 'free' | 'grid') =>
    ((await exportOn(nodes, gridMode)) as unknown as { pixelRatio: number }).pixelRatio;

  it('draws one photo shown 360×270 in free mode at pixelRatio 6', async () => {
    expect(await ratioOf([fakeNode('Image', { x: 360, y: 405, width: 360, height: 270 })], 'free')).toBe(6);
  }, 10000);

  it('keeps pixelRatio 2 for content covering the whole 1080×1080 canvas', async () => {
    expect(await ratioOf([fakeNode('Image', { x: 0, y: 0, width: 1080, height: 1080 })], 'free')).toBe(2);
  }, 10000);

  it('keeps pixelRatio 2 for the whole canvas when there is no photo', async () => {
    expect(await ratioOf([fakeText('Bonjour', 60, { x: 400, y: 500, width: 300, height: 60 })], 'free')).toBe(2);
  }, 10000);

  it('keeps pixelRatio 2 in grid mode, whatever the photos', async () => {
    expect(await ratioOf([fakeNode('Image', { x: 0, y: 0, width: 360, height: 270 })], 'grid')).toBe(2);
  }, 10000);
});

// The saved image's size as Konva makes it: its canvas is side × pixelRatio,
// cut to a whole number by the browser.
describe('useExport, the saved size of small content', () => {
  const savedOf = async (nodes: FakeNode[]) => {
    const o = (await exportOn(nodes, 'free')) as unknown as {
      pixelRatio: number; width: number; height: number;
    };
    return { width: Math.floor(o.width * o.pixelRatio), height: Math.floor(o.height * o.pixelRatio) };
  };

  // A rule reading the width only would draw it at ratio 8: 2160×2880.
  it('saves a portrait photo shown 270×360 at 1620×2160, its height 2160', async () => {
    expect(await savedOf([fakeNode('Image', { x: 405, y: 360, width: 270, height: 360 })]))
      .toEqual({ width: 1620, height: 2160 });
  }, 10000);

  // 2160 ÷ 535 × 535 is 2159.99… in floating point: saved 2159 if not raised.
  it('saves a photo 535 px wide 2160 px wide, not 2159', async () => {
    const size = await savedOf([fakeNode('Image', { x: 100, y: 100, width: 535, height: 401.25 })]);
    expect(size.width).toBe(2160);
  }, 10000);

  it('gives 2160 exactly on the longest side, whatever its size below 1080', () => {
    for (let side = 1; side < 1080; side += 0.25) {
      expect(Math.floor(side * freeExportRatio(side))).toBe(2160);
    }
  });
});
