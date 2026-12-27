import { useState } from 'react';
import { renderHook, act } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { useGrid } from '../useGrid';
import type {
  CanvasElement, ImageElement, TextElement, EmojiElement, StickerElement,
} from '../../types/canvas';

// Changing the layout of a grid keeps the photos already placed. The
// tests go through the hook, on a useState list of elements, as
// PixCollage gives it. The canvas is 1080×1920. Grid mode draws only
// the photo of a cell, so a photo in no cell is neither shown nor saved.
// A photo covering a cell of w×h at cx, cy:
// scale = max(w / width, h / height), x = cx + (w - width × scale) / 2,
// y = cy + (h - height × scale) / 2, rotation 0.
// The elements list is kept in another order than the cells, so
// photos taken in list order are not photos taken in cell order.

const canvasSize = { width: 1080, height: 1920 };

// Each photo starts slid, scaled and turned, so a photo left where it
// was is not a photo placed in its cell.
function photo(id: string, width: number, height: number): ImageElement {
  return {
    id, type: 'image', image: document.createElement('img'),
    x: 13, y: 27, width, height, scaleX: 0.05, scaleY: 0.07, rotation: 15, zIndex: 1,
  };
}

const A = photo('A', 4000, 3000);
const B = photo('B', 3000, 4000);
const C = photo('C', 2000, 2000);
const D = photo('D', 1000, 500);

function setup(initial: CanvasElement[]) {
  const { result } = renderHook(() => {
    const [elements, setElements] = useState<CanvasElement[]>(initial);
    const grid = useGrid({ canvasSize, elements, setElements });
    return { elements, grid };
  });
  return result;
}

type Result = ReturnType<typeof setup>;

// Grid mode is started as PixCollage starts it: mode, then the layout,
// then each photo put in its cell.
function startGrid(result: Result, gridId: string, cells: Array<[string, string]>) {
  act(() => { result.current.grid.setGridMode('grid'); });
  act(() => { result.current.grid.selectGrid(gridId); });
  for (const [zoneId, id] of cells) {
    act(() => { result.current.grid.assignElementToZone(zoneId, id); });
  }
}

function cellsOf(result: Result) {
  return result.current.grid.gridZones.map(z => [z.id, z.elementId ?? null]);
}

function expectCovering(result: Result, id: string, x: number, y: number, scale: number) {
  const el = result.current.elements.find(e => e.id === id) as ImageElement;
  expect(el).toBeDefined();
  expect(el.scaleX).toBeCloseTo(scale, 4);
  expect(el.scaleY).toBeCloseTo(scale, 4);
  expect(el.x).toBeCloseTo(x, 2);
  expect(el.y).toBeCloseTo(y, 2);
  expect(el.rotation).toBe(0);
}

describe('changing the layout of a grid', () => {
  // Photos follow.
  // Given "Grille 2×2" on 1080×1920, photo A (4000×3000) in the top-left
  //   cell, photo B (3000×4000) in the top-right cell; the elements
  //   list holds B before A.
  // When "3 Lignes" is chosen.
  // Then A fills the top row and B the middle row, each covering its
  //   cell and centred; the bottom row is empty (its "+").
  // Clauses and the assertion failing on each:
  // - A in the top row, B in the middle (order of the old cells, not of
  //   the list): the cells list, by cell id.
  // - the bottom row empty: its elementId null in the same list.
  // - A covering, centred: top row 1080×639.36 at 0,0, scale 0.27,
  //   x 0, y -85.32, rotation 0 (A starts at 13,27 turned 15°).
  // - B covering, centred: middle row 1080×641.28 at 0,639.36,
  //   scale 0.36, x 0, y 240, rotation 0.
  // Cheapest wrong change: take the photos in list order; B lands on
  // top and the cells list fails.
  it('puts the photos in the new cells, in the order of the old ones, covering each', () => {
    const result = setup([B, A]);
    startGrid(result, 'grid-2x2', [['tl', 'A'], ['tr', 'B']]);

    act(() => { result.current.grid.selectGrid('3-horizontal'); });

    expect(cellsOf(result)).toEqual([['top', 'A'], ['middle', 'B'], ['bottom', null]]);
    expectCovering(result, 'A', 0, -85.32, 0.27);
    expectCovering(result, 'B', 0, 240, 0.36);
  });

  // Fewer cells than photos.
  // Given "Grille 2×2" with A, B, C, D in its four cells; the elements
  //   list holds D, C, B, A.
  // When "2 Lignes" is chosen.
  // Then A fills the top cell and B the bottom cell; C and D are not
  //   shown and not in the saved image.
  // Clauses and the assertion failing on each:
  // - A top, B bottom (cell order, not list order): the cells list.
  // - C and D not shown nor saved: no cell holds them (grid mode draws
  //   only the photo of a cell), the same exact list.
  // - A covering 1080×960 at 0,0: scale 0.32, x -100, y 0.
  // - B covering 1080×960 at 0,960: scale 0.36, x 0, y 720.
  // Cheapest wrong change: take the photos in list order (D, C); the
  // list fails.
  it('puts the first two photos in the two cells and leaves the others out of every cell', () => {
    const result = setup([D, C, B, A]);
    startGrid(result, 'grid-2x2', [['tl', 'A'], ['tr', 'B'], ['bl', 'C'], ['br', 'D']]);

    act(() => { result.current.grid.selectGrid('2-horizontal'); });

    expect(cellsOf(result)).toEqual([['top', 'A'], ['bottom', 'B']]);
    expectCovering(result, 'A', -100, 0, 0.32);
    expectCovering(result, 'B', 0, 720, 0.36);
  });

  // Photos come back.
  // Given the collage of the scenario before (2×2 with A, B, C, D, the
  //   list holding D, C, B, A, then "2 Lignes").
  // When "Grille 2×2" is chosen again.
  // Then A, B, C and D fill the four cells again.
  // Clauses and the assertion failing on each:
  // - the four cells hold A, B, C, D in that order (old cells, then
  //   the waiting photos): the cells list.
  // - each fills its 540×960 cell: A scale 0.32 at -370,0; B 0.24 at
  //   450,0; C 0.48 at -210,960; D 1.92 at -150,960; rotation 0.
  // Cheapest wrong change: delete C and D when they find no cell, or
  // take photos in list order; the list fails either way.
  it('gives the left-out photos their cells back when the layout has room again', () => {
    const result = setup([D, C, B, A]);
    startGrid(result, 'grid-2x2', [['tl', 'A'], ['tr', 'B'], ['bl', 'C'], ['br', 'D']]);
    act(() => { result.current.grid.selectGrid('2-horizontal'); });

    act(() => { result.current.grid.selectGrid('grid-2x2'); });

    expect(cellsOf(result)).toEqual([['tl', 'A'], ['tr', 'B'], ['bl', 'C'], ['br', 'D']]);
    expectCovering(result, 'A', -370, 0, 0.32);
    expectCovering(result, 'B', 450, 0, 0.24);
    expectCovering(result, 'C', -210, 960, 0.48);
    expectCovering(result, 'D', -150, 960, 1.92);
  });

  // Texts stay.
  // Given a 2×2 grid with photo A in a cell, and a text, an emoji and a
  //   sticker on it.
  // When the layout is changed to "3 Lignes".
  // Then the text, the emoji and the sticker stay where they were.
  // Clauses and the assertion failing on each:
  // - the text, the emoji, the sticker each kept whole (place, size,
  //   angle): each found by id equal to what it was.
  // - all three still there: the same finds.
  // Cheapest wrong change: place every element, not just photos; the
  // text moves and its check fails.
  it('leaves texts, emojis and stickers where they were', () => {
    const text: TextElement = {
      id: 'T', type: 'text', text: 'Hello', fontSize: 48, fontFamily: 'Arial', fill: '#000',
      x: 200, y: 300, rotation: 10, scaleX: 1.5, scaleY: 1.5, zIndex: 2,
    };
    const emoji: EmojiElement = {
      id: 'E', type: 'emoji', emoji: '😀', fontSize: 64,
      x: 700, y: 1500, rotation: -20, scaleX: 2, scaleY: 2, zIndex: 3,
    };
    const sticker: StickerElement = {
      id: 'S', type: 'sticker', stickerId: 'star-1', category: 'stars', size: 100,
      x: 50, y: 1800, rotation: 45, scaleX: 0.8, scaleY: 0.8, zIndex: 4,
    };
    const result = setup([A, text, emoji, sticker]);
    startGrid(result, 'grid-2x2', [['tl', 'A']]);

    act(() => { result.current.grid.selectGrid('3-horizontal'); });

    const byId = (id: string) => result.current.elements.find(e => e.id === id);
    expect(byId('T')).toEqual(text);
    expect(byId('E')).toEqual(emoji);
    expect(byId('S')).toEqual(sticker);
  });

  // Free mode unchanged.
  // Given free mode with photos A and B where the user put them.
  // When a layout ("Grille 2×2") is chosen from "Grid".
  // Then the photos do not move and the layout's lines show as guides.
  // Clauses and the assertion failing on each:
  // - the photos do not move: the elements equal what they were.
  // - still free mode: gridMode is 'free'.
  // - the lines show: the four cells of the layout, none holding a
  //   photo, and the overlay visible.
  // Cheapest wrong change: place the "waiting" photos in free mode too;
  // the elements check fails.
  it('in free mode, shows the layout as guides and moves no photo', () => {
    const result = setup([A, B]);

    act(() => { result.current.grid.selectGrid('grid-2x2'); });

    expect(result.current.elements).toEqual([A, B]);
    expect(result.current.grid.gridMode).toBe('free');
    expect(cellsOf(result)).toEqual([['tl', null], ['tr', null], ['bl', null], ['br', null]]);
    expect(result.current.grid.showGridOverlay).toBe(true);
  });
});
