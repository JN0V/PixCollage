import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { GridZoneContainer } from '../GridZoneContainer';
import { GridOverlay } from '../GridOverlay';

// react-konva stands in as plain elements: each shape renders an
// element carrying its kind, its Konva name and the props that tell
// the marks apart (fill, corner radius, width), its children inside.
// The export hides the nodes named EMPTY_CELL_MARK
// (stage.find('.empty-cell-mark'), see
// src/hooks/__tests__/useExport.test.ts); these tests prove the real
// cell container gives that name to the marks of an empty cell, and to
// nothing else.
vi.mock('react-konva', async () => {
  const R = await import('react');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const shape = (kind: string) => (props: any) =>
    R.createElement(
      'div',
      {
        'data-kind': kind,
        'data-name': props.name ?? '',
        'data-fill': props.fill ?? '',
        'data-corner': props.cornerRadius ?? '',
        'data-width': props.width ?? '',
      },
      props.children,
    );
  return {
    Layer: shape('Layer'),
    Group: shape('Group'),
    Rect: shape('Rect'),
    Line: shape('Line'),
  };
});

const EMPTY_CELL_MARK = 'empty-cell-mark';

// A node is hidden by the export when it, or a group holding it,
// carries the name (Konva's hasName: one of its space-separated words).
function hiddenByExport(el: Element): boolean {
  for (let node: Element | null = el; node; node = node.parentElement) {
    const name = node.getAttribute('data-name');
    if (name && name.split(/\s+/).includes(EMPTY_CELL_MARK)) return true;
  }
  return false;
}

const shapes = (root: HTMLElement, kind: string) =>
  Array.from(root.querySelectorAll(`[data-kind="${kind}"]`));

describe('GridZoneContainer, the marks of an empty cell', () => {
  // Empty cells are clean / The editor is back: the Given "the two
  // bottom cells empty", on the real cell container.
  // Given a cell with no photo (hasElement false) on a 1080 canvas,
  // the line colour #ff0000, When the container draws it, Then its
  // tint (a Rect filled #ff000014, the cell's width) and its "+" (the
  // round Rect of corner 30 and the two white bars) each carry the
  // name the export hides, or sit in a group that does.
  // Clauses: a square cell: the tint Rect named, the round button
  // named, each white bar named; a slanted cell (a clipPath): its
  // tint Line (filled #ff000014) named, and its three "+" Rects; a
  // filled cell (hasElement true, a photo inside): no node named,
  // the photo not hidden.
  // Cheapest wrong change: name the "+" button but not its bars or
  // the tint, or name only the square cell's tint Rect and not the
  // slanted cell's Line; a mark found not named fails. Naming the
  // group of a filled cell too: the filled cell's assertion fails.
  it('names the tint and the plus of an empty cell for the export, and nothing of a filled cell', () => {
    const square = render(
      <GridZoneContainer
        zone={{ id: 'bottom-left', x: 0, y: 0.5, width: 0.5, height: 0.5 }}
        canvasWidth={1080}
        canvasHeight={1080}
        hasElement={false}
        onAddClick={() => {}}
        lineColor="#ff0000"
      />,
    );
    const rects = shapes(square.container, 'Rect');
    const tint = rects.filter(
      (r) => r.getAttribute('data-fill') === '#ff000014' && r.getAttribute('data-width') === '540',
    );
    const button = rects.filter((r) => r.getAttribute('data-corner') === '30');
    const bars = rects.filter((r) => r.getAttribute('data-fill') === 'white');
    expect(tint, 'the tint of a square cell').toHaveLength(1);
    expect(button, 'the round "+" button').toHaveLength(1);
    expect(bars, 'the two bars of the "+"').toHaveLength(2);
    expect(hiddenByExport(tint[0]), 'the tint Rect carries the name').toBe(true);
    expect(hiddenByExport(button[0]), 'the round "+" carries the name').toBe(true);
    bars.forEach((bar, i) => {
      expect(hiddenByExport(bar), `bar ${i} of the "+" carries the name`).toBe(true);
    });
    square.unmount();

    const slanted = render(
      <GridZoneContainer
        zone={{
          id: 'triangle',
          x: 0,
          y: 0.5,
          width: 0.5,
          height: 0.5,
          clipPath: [
            { x: 0, y: 0 },
            { x: 1, y: 0 },
            { x: 0, y: 1 },
          ],
        }}
        canvasWidth={1080}
        canvasHeight={1080}
        hasElement={false}
        onAddClick={() => {}}
        lineColor="#ff0000"
      />,
    );
    const tintLine = shapes(slanted.container, 'Line').filter(
      (l) => l.getAttribute('data-fill') === '#ff000014',
    );
    expect(tintLine, 'the tint of a slanted cell').toHaveLength(1);
    expect(hiddenByExport(tintLine[0]), 'the tint Line carries the name').toBe(true);
    const slantedRects = shapes(slanted.container, 'Rect');
    expect(slantedRects, 'the three Rects of the "+"').toHaveLength(3);
    slantedRects.forEach((r, i) => {
      expect(hiddenByExport(r), `"+" Rect ${i} of a slanted cell carries the name`).toBe(true);
    });
    slanted.unmount();

    const filled = render(
      <GridZoneContainer
        zone={{ id: 'top-left', x: 0, y: 0, width: 0.5, height: 0.5 }}
        canvasWidth={1080}
        canvasHeight={1080}
        hasElement={true}
        onAddClick={() => {}}
        lineColor="#ff0000"
      >
        <div data-testid="photo" />
      </GridZoneContainer>,
    );
    const photo = filled.getByTestId('photo');
    expect(hiddenByExport(photo), 'the photo of a filled cell is not hidden').toBe(false);
    Array.from(filled.container.querySelectorAll('[data-kind]')).forEach((node, i) => {
      expect(hiddenByExport(node), `node ${i} of a filled cell is not named`).toBe(false);
    });
    filled.unmount();
  });
});

describe('GridOverlay, the lines between the cells', () => {
  // Lines stay (as today)
  // Given a 2×2 grid, two cells filled and two empty, its lines shown
  // as chosen under "Lines", When the overlay draws them, Then no line
  // nor shape of it carries the name the export hides, so the lines
  // stay in the saved image.
  // Clauses: the 2×2 grid (four zones, the top two with a photo); the
  // lines drawn (Line nodes present); none named, nor in a named group.
  // Cheapest wrong change: name the overlay's lines with the marks;
  // a named line fails.
  it('gives the lines between the cells no name the export hides', () => {
    const { container } = render(
      <GridOverlay
        zones={[
          { id: 'a', x: 0, y: 0, width: 0.5, height: 0.5, imageId: 'p1' },
          { id: 'b', x: 0.5, y: 0, width: 0.5, height: 0.5, imageId: 'p2' },
          { id: 'c', x: 0, y: 0.5, width: 0.5, height: 0.5 },
          { id: 'd', x: 0.5, y: 0.5, width: 0.5, height: 0.5 },
        ]}
        canvasWidth={1080}
        canvasHeight={1080}
        visible={true}
        lineColor="#ff0000"
        lineStyle="solid"
      />,
    );
    const lines = shapes(container, 'Line');
    expect(lines.length, 'the lines between the cells are drawn').toBeGreaterThan(0);
    Array.from(container.querySelectorAll('[data-kind]')).forEach((node, i) => {
      expect(hiddenByExport(node), `overlay node ${i} is not named`).toBe(false);
    });
  });
});
