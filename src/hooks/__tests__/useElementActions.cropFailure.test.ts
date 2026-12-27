import { useState } from 'react';
import { renderHook, act } from '@testing-library/react';
import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useElementActions } from '../useElementActions';
import type { CanvasElement, ImageElement, TempCropData } from '../../types/canvas';

// A crop that cannot be made ends crop mode with a message and leaves the
// photo as it was, its rotation back when crop mode had set it to 0.

let saved: unknown;
beforeEach(() => {
  const proto = HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
  saved = proto.getContext;
  proto.getContext = () => null; // the browser cannot make the canvas
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  (HTMLCanvasElement.prototype as unknown as Record<string, unknown>).getContext = saved;
  vi.restoreAllMocks();
});

function setup(rotation: number) {
  const setToast = vi.fn();
  const photo: ImageElement = {
    id: 'photo', type: 'image', image: document.createElement('img'),
    x: 100, y: 50, width: 4000, height: 3000,
    scaleX: 0.09, scaleY: 0.09, rotation, zIndex: 1,
  };
  const { result } = renderHook(() => {
    const [elements, setElements] = useState<CanvasElement[]>([photo]);
    const [selectedId, setSelectedId] = useState<string | null>('photo');
    const [isCropping, setIsCropping] = useState(false);
    const [tempCropData, setTempCropData] = useState<TempCropData | null>(null);
    const actions = useElementActions({
      elements, setElements, selectedId, setSelectedId,
      setIsCropping, tempCropData, setTempCropData, setToast,
    });
    return { elements, isCropping, tempCropData, setTempCropData, actions };
  });
  return { result, setToast, photo };
}

it('gives the rotated photo its rotation back when the crop fails', () => {
  const { result, setToast, photo } = setup(30);
  act(() => { result.current.actions.startCrop(); });
  expect((result.current.elements[0] as ImageElement).rotation).toBe(0);
  act(() => { result.current.actions.applyCrop(); });

  expect(result.current.isCropping).toBe(false);
  expect(result.current.tempCropData).toBeNull();
  expect(setToast).toHaveBeenCalledWith('toast.cropFailed');
  const el = result.current.elements[0] as ImageElement;
  expect(el.rotation).toBe(30);
  expect(el.image).toBe(photo.image);
  expect([el.width, el.height, el.scaleX, el.scaleY]).toEqual([4000, 3000, 0.09, 0.09]);
});

it('says the crop failed when the box does not touch the photo', () => {
  (HTMLCanvasElement.prototype as unknown as Record<string, unknown>).getContext = saved;
  const { result, setToast, photo } = setup(0);
  act(() => { result.current.actions.startCrop(); });
  act(() => {
    result.current.setTempCropData((p) => ({ ...(p as TempCropData), x: 600, y: 400, width: 50, height: 50 }));
  });
  act(() => { result.current.actions.applyCrop(); });

  expect(result.current.isCropping).toBe(false);
  expect(setToast).toHaveBeenCalledWith('toast.cropFailed');
  expect(result.current.elements[0]).toEqual(photo);
});

// Failed crop after a resize: the red box's onTransformEnd hands back
// { x, y, width, height } only; the angle comes back all the same.
it('gives the turned photo its angle back when the crop fails after a resize', () => {
  const { result, setToast, photo } = setup(52);
  act(() => { result.current.actions.startCrop(); });
  act(() => { result.current.setTempCropData({ x: 136, y: 77, width: 180, height: 135 }); });
  act(() => { result.current.actions.applyCrop(); });

  expect(result.current.isCropping).toBe(false);
  expect(setToast).toHaveBeenCalledWith('toast.cropFailed');
  const el = result.current.elements[0] as ImageElement;
  expect(el.rotation).toBe(52);
  expect([el.x, el.y]).toEqual([100, 50]);
  expect(el.image).toBe(photo.image);
  expect([el.width, el.height, el.scaleX, el.scaleY]).toEqual([4000, 3000, 0.09, 0.09]);
});
