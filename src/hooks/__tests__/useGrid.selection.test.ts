import { useState } from 'react';
import { renderHook, act } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { useGrid } from '../useGrid';
import type { CanvasElement, ImageElement } from '../../types/canvas';

// A photo a new layout puts aside is hidden: it is no longer selected,
// so "Supprimer" cannot delete it. A photo that stays in a cell keeps
// its selection.

const canvasSize = { width: 1080, height: 1920 };

function photo(id: string): ImageElement {
  return {
    id, type: 'image', image: document.createElement('img'),
    x: 0, y: 0, width: 1000, height: 800, scaleX: 1, scaleY: 1, rotation: 0, zIndex: 1,
  };
}

function setup(selected: string) {
  const { result } = renderHook(() => {
    const [elements, setElements] = useState<CanvasElement[]>(
      ['A', 'B', 'C', 'D'].map(photo)
    );
    const [selectedId, setSelectedId] = useState<string | null>(selected);
    const grid = useGrid({ canvasSize, elements, setElements, setSelectedId });
    return { grid, selectedId };
  });
  act(() => { result.current.grid.setGridMode('grid'); });
  act(() => { result.current.grid.selectGrid('grid-2x2'); });
  const cells: Array<[string, string]> = [['tl', 'A'], ['tr', 'B'], ['bl', 'C'], ['br', 'D']];
  for (const [zoneId, id] of cells) {
    act(() => { result.current.grid.assignElementToZone(zoneId, id); });
  }
  return result;
}

describe('the selection when the layout changes', () => {
  it('drops the selection of a photo put aside, and the four photos come back', () => {
    const result = setup('D');
    act(() => { result.current.grid.selectGrid('2-horizontal'); });
    expect(result.current.selectedId).toBeNull();

    act(() => { result.current.grid.selectGrid('grid-2x2'); });
    expect(result.current.grid.gridZones.map(z => z.elementId)).toEqual(['A', 'B', 'C', 'D']);
  });

  it('keeps the selection of a photo that stays in a cell', () => {
    const result = setup('B');
    act(() => { result.current.grid.selectGrid('2-horizontal'); });
    expect(result.current.selectedId).toBe('B');
  });
});
