import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type Konva from 'konva';
import { useExport } from '../useExport';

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

// The marks of an empty grid cell: the tinted background (a Rect, or a
// Line for a slanted cell, filled with the line colour at low opacity)
// and the round "+" button (three Rects), drawn by the grid cell
// container. The fix finds them on the stage by their Konva name,
// EMPTY_CELL_MARK: stage.find('.empty-cell-mark') answers them here as
// Konva does (a selector ".name", "#id", a class name, comma-separated,
// or a function each node is passed to; hasName, name, getAttr too).
// That the real container gives its marks this name is checked in
// src/components/canvas/__tests__/GridZoneContainer.test.tsx.
// Each node of this stand-in keeps its own visible state, read and set
// the ways Konva gives (visible(), visible(false), hide(), show(),
// setAttr('visible', …), isVisible()), and its listening state.
const EMPTY_CELL_MARK = 'empty-cell-mark';

type ShapeClass = 'Image' | 'Rect' | 'Line';

interface GridShape {
  className: ShapeClass;
  attrs: Record<string, unknown>;
  getClassName: () => string;
  getType: () => string;
  name: () => string;
  hasName: (n: string) => boolean;
  id: () => string;
  getAttr: (key: string) => unknown;
  setAttr: (key: string, value: unknown) => GridShape;
  visible: (v?: boolean) => boolean | GridShape;
  isVisible: () => boolean;
  hide: () => GridShape;
  show: () => GridShape;
  listening: (v?: boolean) => boolean | GridShape;
  isListening: () => boolean;
  getClientRect: () => Box;
  getLayer: () => unknown;
  getStage: () => unknown;
  getParent: () => unknown;
  shown: () => boolean;
  listens: () => boolean;
}

const fakeLayer = { batchDraw: () => {}, draw: () => {} };

function gridShape(className: ShapeClass, box: Box, name = ''): GridShape {
  let shown = true;
  let listens = true;
  const attrs: Record<string, unknown> = {};
  Object.defineProperty(attrs, 'name', { get: () => name, enumerable: true });
  Object.defineProperty(attrs, 'visible', { get: () => shown, enumerable: true });
  Object.defineProperty(attrs, 'listening', { get: () => listens, enumerable: true });
  const node: GridShape = {
    className,
    attrs,
    getClassName: () => className,
    getType: () => 'Shape',
    name: () => name,
    hasName: (n: string) => name.split(' ').includes(n),
    id: () => '',
    getAttr: (key: string) => attrs[key],
    setAttr: (key: string, value: unknown) => {
      if (key === 'visible') shown = value !== false;
      if (key === 'listening') listens = value !== false;
      return node;
    },
    visible: (v?: boolean) => {
      if (v === undefined) return shown;
      shown = v;
      return node;
    },
    isVisible: () => shown,
    hide: () => {
      shown = false;
      return node;
    },
    show: () => {
      shown = true;
      return node;
    },
    listening: (v?: boolean) => {
      if (v === undefined) return listens;
      listens = v;
      return node;
    },
    isListening: () => listens,
    getClientRect: () => ({ ...box }),
    getLayer: () => fakeLayer,
    getStage: () => null,
    getParent: () => fakeLayer,
    shown: () => shown,
    listens: () => listens,
  };
  return node;
}

// A 2×2 grid on the 1080×1080 canvas. A filled cell holds a photo (an
// Image node); an empty one the marks the cell container draws: its
// tint (a Rect the cell's size) and its "+" (a round Rect of 60 and
// two white bars), each named EMPTY_CELL_MARK. The lines between the
// cells, as the grid overlay draws them under "Lines", are Line nodes
// with no name: the middle lines and the canvas's edges.
function twoByTwo(filled: [boolean, boolean, boolean, boolean]) {
  const cells: Box[] = [
    { x: 0, y: 0, width: 540, height: 540 },
    { x: 540, y: 0, width: 540, height: 540 },
    { x: 0, y: 540, width: 540, height: 540 },
    { x: 540, y: 540, width: 540, height: 540 },
  ];
  const photos: GridShape[] = [];
  const marks: GridShape[] = [];
  const buttons: GridShape[] = [];
  cells.forEach((cell, i) => {
    if (filled[i]) {
      photos.push(gridShape('Image', cell));
      return;
    }
    const cx = cell.x + cell.width / 2;
    const cy = cell.y + cell.height / 2;
    const button = gridShape('Rect', { x: cx - 30, y: cy - 30, width: 60, height: 60 }, EMPTY_CELL_MARK);
    buttons.push(button);
    marks.push(
      gridShape('Rect', cell, EMPTY_CELL_MARK),
      button,
      gridShape('Rect', { x: cx - 15, y: cy - 3, width: 30, height: 6 }, EMPTY_CELL_MARK),
      gridShape('Rect', { x: cx - 3, y: cy - 15, width: 6, height: 30 }, EMPTY_CELL_MARK),
    );
  });
  const lines: GridShape[] = [
    gridShape('Line', { x: 539, y: 0, width: 2, height: 1080 }),
    gridShape('Line', { x: 0, y: 539, width: 1080, height: 2 }),
    gridShape('Line', { x: 0, y: -1, width: 1080, height: 2 }),
    gridShape('Line', { x: 0, y: 1079, width: 1080, height: 2 }),
    gridShape('Line', { x: -1, y: 0, width: 2, height: 1080 }),
    gridShape('Line', { x: 1079, y: 0, width: 2, height: 1080 }),
  ];
  return { photos, marks, buttons, lines, all: [...photos, ...marks, ...lines] };
}

// Runs one grid mode export on a stage holding the nodes. toDataURL
// records, at the moment it is called, which nodes are visible, then
// returns an image or, when failing, throws as a canvas too large
// would. Returns those records and the options toDataURL received.
async function exportGrid(nodes: GridShape[], failing = false) {
  const seenVisible = new Map<GridShape, boolean>();
  const toDataURL = vi.fn((options: unknown) => {
    void options;
    nodes.forEach((n) => seenVisible.set(n, n.shown()));
    if (failing) throw new Error('canvas too large');
    return 'data:image/png;base64,QUJD';
  });
  const find = (selector: string | ((node: GridShape) => boolean)) => {
    if (typeof selector === 'function') return nodes.filter((n) => selector(n));
    const parts = selector.split(',').map((s) => s.trim()).filter(Boolean);
    return nodes.filter((n) =>
      parts.some((p) => {
        if (p.startsWith('.')) return n.hasName(p.slice(1));
        if (p.startsWith('#')) return n.id() === p.slice(1);
        return n.className === p;
      }),
    );
  };
  const layer = Object.assign(fakeLayer, {
    find,
    findOne: (s: string | ((node: GridShape) => boolean)) => find(s)[0],
    getChildren: () => nodes,
  });
  const stage = {
    toDataURL,
    find,
    findOne: (s: string | ((node: GridShape) => boolean)) => find(s)[0],
    getLayers: () => [layer],
    getChildren: () => [layer],
    batchDraw: () => {},
    draw: () => {},
    width: () => 1080,
    height: () => 1080,
  };
  const stageRef = { current: stage as unknown as Konva.Stage };
  const { result } = renderHook(() =>
    useExport({
      stageRef,
      canvasSize: { width: 1080, height: 1080 },
      gridMode: '2x2' as never,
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
  return { seenVisible, options: toDataURL.mock.calls[0][0] as unknown, result };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('useExport, the marks of empty grid cells', () => {
  // Empty cells are clean
  // Given "Grille 2×2" with the two top cells filled and the two bottom
  // cells empty, When I export, Then the bottom half of the saved image
  // shows no "+" button and no tint: it is as an empty part of the
  // canvas is saved today.
  // Clauses: the 2×2 grid (four cells of 540 on the 1080 canvas, grid
  // mode); top cells filled (two Image nodes, kept visible); bottom
  // cells empty (their tint Rect and their three "+" Rects, named
  // EMPTY_CELL_MARK, as the container test proves the real cell
  // container names them); no "+" and no tint: every one of those
  // eight nodes is hidden at the moment toDataURL is called; saved
  // as an empty part of the canvas: the whole canvas is saved (0,0
  // 1080×1080), nothing drawn in their place (the photos stay as
  // they are).
  // Cheapest wrong change: hide the button but not the bars, or the
  // "+" but not the tint, or one cell only; a node seen visible fails.
  // Hiding every shape: the photos' assertion fails.
  it('hides the tint and the plus of every empty cell while the image is made', async () => {
    const grid = twoByTwo([true, true, false, false]);

    const { seenVisible, options, result } = await exportGrid(grid.all);

    grid.marks.forEach((mark, i) => {
      expect(seenVisible.get(mark), `empty cell mark ${i} hidden in the image`).toBe(false);
    });
    grid.photos.forEach((photo, i) => {
      expect(seenVisible.get(photo), `photo ${i} in the image`).toBe(true);
    });
    expect(options).toMatchObject({ x: 0, y: 0, width: 1080, height: 1080 });
    await waitFor(() => expect(result.current.isExporting).toBe(false), { timeout: 3000 });
  }, 10000);

  // Lines stay
  // Given the same grid, When I export, Then the lines between the
  // cells are in the saved image, drawn as chosen under "Lines", as
  // today.
  // Clauses: the same 2×2 grid, top filled, bottom empty; the lines
  // between the cells (the overlay's Line nodes, no name): every one
  // visible when toDataURL is called; the photos too.
  // Cheapest wrong change: hide every Line or every unnamed shape
  // along with the marks (a slanted cell's tint is a Line); a line
  // seen hidden fails.
  it('keeps the lines between the cells in the image of a grid with empty cells', async () => {
    const grid = twoByTwo([true, true, false, false]);

    const { seenVisible, result } = await exportGrid(grid.all);

    grid.lines.forEach((line, i) => {
      expect(seenVisible.get(line), `line ${i} in the image`).toBe(true);
    });
    grid.photos.forEach((photo, i) => {
      expect(seenVisible.get(photo), `photo ${i} in the image`).toBe(true);
    });
    await waitFor(() => expect(result.current.isExporting).toBe(false), { timeout: 3000 });
  }, 10000);

  // The editor is back (export done)
  // Given the same grid, When the export is over, Then the two empty
  // cells show their "+" and their tint on screen again, and a tap on
  // a "+" opens the photo picker.
  // Clauses: the same grid; the marks were hidden for the image (each
  // seen hidden when toDataURL ran, else nothing was given back); the
  // export over (isExporting false); shown again: every one of the
  // eight marks visible; a tap reaches the "+": Konva hits only a
  // visible, listening shape, so each round button is visible and
  // listening again (its click handler is the container's, untouched).
  // Cheapest wrong change: hide the marks and never show them, or show
  // the tint but not the "+"; a mark left hidden fails.
  it('shows the marks of empty cells again once the export is over', async () => {
    const grid = twoByTwo([true, true, false, false]);

    const { seenVisible, result } = await exportGrid(grid.all);
    await waitFor(() => expect(result.current.isExporting).toBe(false), { timeout: 3000 });

    grid.marks.forEach((mark, i) => {
      expect(seenVisible.get(mark), `empty cell mark ${i} hidden in the image`).toBe(false);
      expect(mark.shown(), `empty cell mark ${i} shown again`).toBe(true);
    });
    grid.buttons.forEach((button, i) => {
      expect(button.listens(), `"+" ${i} answers a tap`).toBe(true);
    });
  }, 10000);

  // The editor is back (export failed)
  // Given the same grid, When the export is over, its image failing
  // (toDataURL throws), Then the two empty cells show their "+" and
  // their tint on screen again, and a tap on a "+" opens the photo
  // picker.
  // Clauses: as above, the image failing: toDataURL throws; the
  // marks hidden for it (seen hidden at the call); after, every one
  // visible again and each "+" listening. Whether the failure is then
  // told or left to the caller is not this scenario's: an error left
  // unhandled is caught here, not counted.
  // Cheapest wrong change: show the marks again only after a
  // successful toDataURL (no finally); they stay hidden and it fails.
  it('shows the marks of empty cells again when making the image fails', async () => {
    const saved = process.listeners('unhandledRejection');
    process.removeAllListeners('unhandledRejection');
    const swallow = () => {};
    process.on('unhandledRejection', swallow);
    try {
      const grid = twoByTwo([true, true, false, false]);

      const { seenVisible } = await exportGrid(grid.all, true);

      grid.marks.forEach((mark, i) => {
        expect(seenVisible.get(mark), `empty cell mark ${i} hidden in the image`).toBe(false);
      });
      await waitFor(
        () => {
          grid.marks.forEach((mark, i) => {
            expect(mark.shown(), `empty cell mark ${i} shown again`).toBe(true);
          });
        },
        { timeout: 3000 },
      );
      grid.buttons.forEach((button, i) => {
        expect(button.listens(), `"+" ${i} answers a tap`).toBe(true);
      });
      await sleep(700);
    } finally {
      await sleep(50);
      process.off('unhandledRejection', swallow);
      saved.forEach((listener) => process.on('unhandledRejection', listener));
    }
  }, 10000);

  // Full grid unchanged
  // Given a grid with every cell filled, When I export, Then the saved
  // image is the one saved today.
  // Clauses: every cell filled (four Image nodes, no mark); the lines
  // between them; the image saved today: toDataURL receives exactly
  // today's options (PNG, pixel ratio 2, 0,0 1080×1080) and sees every
  // photo and every line visible; nothing is left changed after.
  // Cheapest wrong change: hide every Rect or every unnamed shape in
  // grid mode; a line or a photo seen hidden fails.
  it('saves a full grid as today', async () => {
    const grid = twoByTwo([true, true, true, true]);

    const { seenVisible, options, result } = await exportGrid(grid.all);

    expect(options).toEqual({ pixelRatio: 2, mimeType: 'image/png', x: 0, y: 0, width: 1080, height: 1080 });
    grid.all.forEach((node, i) => {
      expect(seenVisible.get(node), `node ${i} in the image`).toBe(true);
    });
    await waitFor(() => expect(result.current.isExporting).toBe(false), { timeout: 3000 });
    grid.all.forEach((node, i) => {
      expect(node.shown(), `node ${i} still shown`).toBe(true);
    });
  }, 10000);
});
