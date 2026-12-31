import { useRef } from 'react';
import { render } from '@testing-library/react';
import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import type Konva from 'konva';
import { Stage, Layer } from 'react-konva';
import { ImageElement } from '../canvas/ImageElement';
import type { ImageElement as Photo } from '../../types/canvas';

// The photo drawn by the real react-konva and konva, its sliders given
// as the effects panel stores them (100 is a slider at 100 %). The
// canvas context draws nothing (a stand-in whose every method is a
// no-op): the pixels are read by running the filters ImageElement set
// on the photo's Konva node, in their order and bound to that node as
// Konva does when it draws them, on a two-pixel picture: one light
// grey (200) and one dark grey (50).

const saved: Record<string, unknown> = {};

function fakeContext() {
  return new Proxy({}, {
    get: (_target, prop) => {
      if (typeof prop !== 'string' || prop.endsWith('BackingStorePixelRatio')) return undefined;
      if (prop === 'measureText') return () => ({ width: 0 });
      if (prop === 'getImageData' || prop === 'createImageData') {
        return () => ({ data: new Uint8ClampedArray(4) });
      }
      if (prop.startsWith('create')) return () => ({ addColorStop: () => {} });
      return () => {};
    },
    set: () => true,
  });
}

beforeEach(() => {
  const canvasProto = HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
  saved.getContext = canvasProto.getContext;
  canvasProto.getContext = () => fakeContext();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  const canvasProto = HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
  canvasProto.getContext = saved.getContext;
  vi.restoreAllMocks();
});

type Sliders = NonNullable<Photo['filters']>;
const AS_LOADED: Sliders = {
  brightness: 100, contrast: 100, blur: 0, grayscale: false, sepia: false, saturation: 100,
};

const LIGHT = 200;
const DARK = 50;

// The photo, selected, with the sliders `filters`, on an 800 × 600
// canvas; gives its Konva node once ImageElement has set its filters.
function shown(filters: Sliders): Konva.Image {
  const ref: { current: Konva.Stage | null } = { current: null };
  function Harness() {
    const stageRef = useRef<Konva.Stage>(null);
    ref.current = null;
    return (
      <Stage ref={(s) => { stageRef.current = s; ref.current = s; }} width={800} height={600}>
        <Layer>
          <ImageElement
            imageData={{
              id: 'photo', type: 'image', image: document.createElement('img'),
              x: 10, y: 10, width: 2, height: 1, scaleX: 1, scaleY: 1, rotation: 0, zIndex: 1,
              filters,
            } as Photo}
            isSelected={true}
            onSelect={() => {}}
            onTransform={() => {}}
            isCropping={false}
            tempCropData={null}
            onCropChange={() => {}}
          />
        </Layer>
      </Stage>
    );
  }
  render(<Harness />);
  const node = ref.current!.findOne('.image-photo') as Konva.Image;
  expect(node).toBeTruthy();
  return node;
}

// The light and the dark pixel's grey after the node's filters ran.
function filtered(node: Konva.Image): { light: number; dark: number } {
  const data = Uint8ClampedArray.from([LIGHT, LIGHT, LIGHT, 255, DARK, DARK, DARK, 255]);
  const picture = { data, width: 2, height: 1, colorSpace: 'srgb' } as unknown as ImageData;
  for (const f of node.filters() ?? []) {
    if (typeof f !== 'function') throw new Error(`filter not a function: ${String(f)}`);
    (f as (this: Konva.Node, img: ImageData) => void).call(node, picture);
  }
  return { light: data[0], dark: data[4] };
}

// Lower contrast
// Given a photo selected, When I move "Contrast" to 0 %, Then its light
// and dark parts come close to one grey.
// Clauses: a photo selected (rendered with isSelected); Contrast at 0 %
// (contrast 0, every other slider as loaded); light and dark close
// (the two greys within 10 of each other, from 150 apart); to one grey
// (that grey between the dark and the light, not black nor white).
// Cheapest wrong change: passing the slider on as -1 to 1, as today,
// leaves them about 147 apart and fails the first check.
it('brings the light and dark parts close to one grey when Contrast is at 0 %', () => {
  const { light, dark } = filtered(shown({ ...AS_LOADED, contrast: 0 }));
  expect(Math.abs(light - dark)).toBeLessThanOrEqual(10);
  expect(dark).toBeGreaterThan(DARK);
  expect(light).toBeLessThan(LIGHT);
});

// Higher contrast
// Given a photo selected, When I move "Contrast" to 200 %, Then its
// light parts are lighter and its dark parts darker.
// Clauses: Contrast at 200 % (contrast 200, the rest as loaded); light
// lighter (above 200 by more than 25, a change one sees); dark darker
// (below 50 by more than 25).
// Cheapest wrong change: today's -1 to 1 gives about 201 and 48, failing
// both; making only the light part lighter fails on the dark.
it('makes the light parts lighter and the dark parts darker when Contrast is at 200 %', () => {
  const { light, dark } = filtered(shown({ ...AS_LOADED, contrast: 200 }));
  expect(light).toBeGreaterThan(LIGHT + 25);
  expect(dark).toBeLessThan(DARK - 25);
});

// Untouched
// Given "Contrast" at 100 %, When I move another slider, Then the
// contrast stays the photo's own.
// Clauses: Contrast at 100 % (contrast 100); another slider moved (one
// row Brightness to 120 %, which shares the contrast's filter, one row
// Saturation to 150 %); the contrast its own (the light and the dark
// still 150 apart, within 2 for rounding).
// Cheapest wrong change: mapping 100 % to anything but no change (say
// contrast - 50) spreads or squeezes the gap and fails.
it.each([
  ['Brightness', { brightness: 120 }],
  ['Saturation', { saturation: 150 }],
] as [string, Partial<Sliders>][])(
  'keeps the photo contrast when Contrast is at 100 %% and %s is moved',
  (_name, moved) => {
    const { light, dark } = filtered(shown({ ...AS_LOADED, ...moved, contrast: 100 }));
    expect(Math.abs(light - dark - (LIGHT - DARK))).toBeLessThanOrEqual(2);
  },
);
