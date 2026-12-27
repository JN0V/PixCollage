import { useState } from 'react';
import { renderHook, act } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { useGrid } from '../useGrid';
import type { CanvasElement, ImageElement } from '../../types/canvas';

// A layout change carries the photos of the cells; a new start
// ("New", then a grid) still begins with empty cells, and a photo
// deleted from the collage is never carried into a cell.

const canvasSize = { width: 1080, height: 1920 };

function photo(id: string): ImageElement {
  return {
    id, type: 'image', image: document.createElement('img'),
    x: 0, y: 0, width: 1000, height: 1000, scaleX: 1, scaleY: 1, rotation: 0, zIndex: 1,
  };
}

function setup(initial: CanvasElement[]) {
  const { result } = renderHook(() => {
    const [elements, setElements] = useState<CanvasElement[]>(initial);
    const grid = useGrid({ canvasSize, elements, setElements });
    return { elements, setElements, grid };
  });
  return result;
}

describe('starting and changing a grid', () => {
  it('starts a new grid with empty cells, as PixCollage does after emptying the collage', () => {
    const result = setup([photo('A'), photo('B'), photo('C')]);
    act(() => { result.current.grid.setGridMode('grid'); });
    act(() => { result.current.grid.selectGrid('grid-2x2'); });
    act(() => { result.current.grid.assignElementToZone('tl', 'A'); });
    act(() => { result.current.grid.assignElementToZone('tr', 'B'); });
    act(() => { result.current.grid.assignElementToZone('bl', 'C'); });
    act(() => { result.current.grid.selectGrid('2-horizontal'); }); // C waits

    // As handleStartGridMode: empty the collage, then start, in one event
    act(() => {
      result.current.setElements([]);
      result.current.grid.clearGrid();
      result.current.grid.startGrid('3-horizontal');
    });

    expect(result.current.grid.gridMode).toBe('grid');
    expect(result.current.grid.gridZones.map(z => z.elementId ?? null)).toEqual([null, null, null]);

    // A waiting photo of the old collage does not come back either
    act(() => { result.current.setElements([photo('C')]); });
    act(() => { result.current.grid.selectGrid('grid-2x2'); });
    expect(result.current.grid.gridZones.map(z => z.elementId ?? null)).toEqual([null, null, null, null]);
  });

  it('does not carry a photo deleted from the collage into the new cells', () => {
    const result = setup([photo('A'), photo('B')]);
    act(() => { result.current.grid.setGridMode('grid'); });
    act(() => { result.current.grid.selectGrid('grid-2x2'); });
    act(() => { result.current.grid.assignElementToZone('tl', 'A'); });
    act(() => { result.current.grid.assignElementToZone('tr', 'B'); });
    act(() => { result.current.setElements(prev => prev.filter(e => e.id !== 'A')); });

    act(() => { result.current.grid.selectGrid('3-horizontal'); });

    expect(result.current.grid.gridZones.map(z => z.elementId ?? null)).toEqual(['B', null, null]);
  });
});
