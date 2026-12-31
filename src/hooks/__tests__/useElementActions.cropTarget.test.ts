import { useState } from 'react';
import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useElementActions } from '../useElementActions';
import type { CanvasElement, ImageElement, TempCropData } from '../../types/canvas';

// Issue #99: "Apply", "Cancel" and a failed crop act on the photo crop mode
// began on, even when another one is selected by the time they run.

const saved: Record<string, unknown> = {};

beforeEach(() => {
  const canvasProto = HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
  const url = URL as unknown as Record<string, unknown>;
  saved.getContext = canvasProto.getContext;
  saved.toBlob = canvasProto.toBlob;
  saved.create = url.createObjectURL;
  saved.revoke = url.revokeObjectURL;
  saved.src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
  canvasProto.getContext = () => ({ drawImage: () => {} });
  canvasProto.toBlob = (cb: (b: Blob | null) => void) => setTimeout(() => cb(new Blob(['x'])), 0);
  url.createObjectURL = () => 'blob:cropped';
  url.revokeObjectURL = () => {};
  Object.defineProperty(HTMLImageElement.prototype, 'src', {
    configurable: true,
    get() { return ''; },
    set(this: HTMLImageElement) { setTimeout(() => this.dispatchEvent(new Event('load')), 0); },
  });
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  const canvasProto = HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
  const url = URL as unknown as Record<string, unknown>;
  canvasProto.getContext = saved.getContext;
  canvasProto.toBlob = saved.toBlob;
  url.createObjectURL = saved.create;
  url.revokeObjectURL = saved.revoke;
  Object.defineProperty(HTMLImageElement.prototype, 'src', saved.src as PropertyDescriptor);
  vi.restoreAllMocks();
});

// Two photos shown 360×270: "red" turned to 50°, "blue" straight beside it.
function setup() {
  const red: ImageElement = {
    id: 'red', type: 'image', image: document.createElement('img'),
    x: 100, y: 50, width: 4000, height: 3000,
    scaleX: 0.09, scaleY: 0.09, rotation: 50, zIndex: 1,
  };
  const blue: ImageElement = {
    id: 'blue', type: 'image', image: document.createElement('img'),
    x: 500, y: 50, width: 4000, height: 3000,
    scaleX: 0.09, scaleY: 0.09, rotation: 0, zIndex: 2,
  };
  const { result } = renderHook(() => {
    const [elements, setElements] = useState<CanvasElement[]>([red, blue]);
    const [selectedId, setSelectedId] = useState<string | null>('red');
    const [isCropping, setIsCropping] = useState(false);
    const [tempCropData, setTempCropData] = useState<TempCropData | null>(null);
    const actions = useElementActions({
      elements, setElements, selectedId, setSelectedId,
      setIsCropping, tempCropData, setTempCropData,
    });
    return { elements, isCropping, setSelectedId, setTempCropData, actions };
  });
  return { result, red, blue };
}

type Result = ReturnType<typeof setup>['result'];
const find = (result: Result, id: string) =>
  result.current.elements.find((el) => el.id === id) as ImageElement;

describe('a crop stays on the photo it began on', () => {
  it('gives the first photo its angle back on Cancel, the other selected meanwhile', async () => {
    const { result, blue } = setup();
    act(() => { result.current.actions.startCrop(); });
    act(() => { result.current.setSelectedId('blue'); });
    act(() => { result.current.actions.cancelCrop(); });

    await waitFor(() => expect(result.current.isCropping).toBe(false));
    expect(find(result, 'red').rotation).toBe(50);
    expect(find(result, 'blue')).toEqual(blue);
  });

  it('crops the first photo on Apply, the other selected meanwhile, even with the box touching the other', async () => {
    const { result, red, blue } = setup();
    act(() => { result.current.actions.startCrop(); });
    // The red box made smaller, then stretched to just touch the blue photo
    act(() => { result.current.setTempCropData({ x: 136, y: 77, width: 364.1, height: 135 }); });
    act(() => { result.current.setSelectedId('blue'); });
    act(() => { result.current.actions.applyCrop(); });

    await waitFor(() => expect(result.current.isCropping).toBe(false));
    const first = find(result, 'red');
    expect(first.rotation).toBe(50);
    expect(first.image).not.toBe(red.image);
    expect(first.width * first.scaleX).toBeCloseTo(324, 3);
    expect(first.height * first.scaleY).toBeCloseTo(135, 3);
    expect(find(result, 'blue')).toEqual(blue);
  });

  it('gives the first photo its angle back when the crop fails, the other selected meanwhile', async () => {
    const { result, blue } = setup();
    act(() => { result.current.actions.startCrop(); });
    // A box that lies beside the red photo: the crop fails
    act(() => { result.current.setTempCropData({ x: 900, y: 900, width: 10, height: 10 }); });
    act(() => { result.current.setSelectedId('blue'); });
    act(() => { result.current.actions.applyCrop(); });

    await waitFor(() => expect(result.current.isCropping).toBe(false));
    expect(find(result, 'red').rotation).toBe(50);
    expect(find(result, 'blue')).toEqual(blue);
  });
});
