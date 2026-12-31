import { render, act } from '@testing-library/react';
import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import type Konva from 'konva';
import { Stage, Layer } from 'react-konva';
import { ImageElement } from '../ImageElement';
import type { ImageElement as Photo } from '../../../types/canvas';

// Saved as seen: the export draws the stage with stage.toDataURL (see
// src/hooks/useExport.ts), and Konva draws a filtered photo from its
// cache, running the filters on the cache's pixels when it draws it.
// The canvas context is a stand-in: every picture it gives
// (getImageData) holds one light grey pixel (200) and one dark grey
// pixel (50), and each picture put back (putImageData) is recorded: the
// pixels the export draws, after the real Konva filters ran on them.

const LIGHT = 200;
const DARK = 50;
const saved: Record<string, unknown> = {};
let put: Uint8ClampedArray[] = [];

function fakeContext() {
  return new Proxy({}, {
    get: (_target, prop) => {
      if (typeof prop !== 'string' || prop.endsWith('BackingStorePixelRatio')) return undefined;
      if (prop === 'measureText') return () => ({ width: 0 });
      if (prop === 'getImageData' || prop === 'createImageData') {
        return () => ({
          data: Uint8ClampedArray.from([LIGHT, LIGHT, LIGHT, 255, DARK, DARK, DARK, 255]),
          width: 2,
          height: 1,
        });
      }
      if (prop === 'putImageData') {
        return (img: { data: Uint8ClampedArray }) => { put.push(Uint8ClampedArray.from(img.data)); };
      }
      if (prop.startsWith('create')) return () => ({ addColorStop: () => {} });
      return () => {};
    },
    set: () => true,
  });
}

beforeEach(() => {
  put = [];
  const canvasProto = HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
  saved.getContext = canvasProto.getContext;
  saved.toDataURL = canvasProto.toDataURL;
  canvasProto.getContext = () => fakeContext();
  canvasProto.toDataURL = () => 'data:image/png;base64,QUJD';
  vi.useFakeTimers();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  const canvasProto = HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
  canvasProto.getContext = saved.getContext;
  canvasProto.toDataURL = saved.toDataURL;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// The light and dark greys of the photo in the exported image, the
// photo's contrast slider at `contrast` %.
function exported(contrast: number): { light: number; dark: number } {
  const ref: { current: Konva.Stage | null } = { current: null };
  render(
    <Stage ref={(s) => { ref.current = s; }} width={800} height={600}>
      <Layer>
        <ImageElement
          imageData={{
            id: 'photo', type: 'image', image: document.createElement('img'),
            x: 10, y: 10, width: 2, height: 1, scaleX: 1, scaleY: 1, rotation: 0, zIndex: 1,
            filters: { brightness: 100, contrast, blur: 0, grayscale: false, sepia: false, saturation: 100 },
          } as Photo}
          isSelected={false}
          onSelect={() => {}}
          onTransform={() => {}}
          isCropping={false}
          tempCropData={null}
          onCropChange={() => {}}
        />
      </Layer>
    </Stage>,
  );
  // The photo's filtered cache is made a moment after the slider moved.
  act(() => { vi.advanceTimersByTime(1000); });
  const node = ref.current!.findOne('.image-photo') as Konva.Image;
  expect(node.isCached()).toBe(true);
  ref.current!.toDataURL({ pixelRatio: 1 });
  // The pixels of the filtered cache toDataURL draws: Konva filters them
  // once, at the first draw after the cache was made, export included.
  expect(put.length).toBeGreaterThan(0);
  const data = put[put.length - 1];
  return { light: data[0], dark: data[4] };
}

it('exports the photo flat grey when Contrast is at 0 %', () => {
  const { light, dark } = exported(0);
  expect(Math.abs(light - dark)).toBeLessThanOrEqual(10);
  expect(dark).toBeGreaterThan(DARK);
  expect(light).toBeLessThan(LIGHT);
});

it('exports the photo strongly contrasted when Contrast is at 200 %', () => {
  const { light, dark } = exported(200);
  expect(light).toBeGreaterThan(LIGHT + 25);
  expect(dark).toBeLessThan(DARK - 25);
});
