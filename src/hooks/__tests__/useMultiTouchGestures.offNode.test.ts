import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, type Mock } from 'vitest';
import type Konva from 'konva';
import { useMultiTouchGestures } from '../useMultiTouchGestures';

// The fingers turning a node may leave it: konva then hands their moves
// and their lifting to the stage. A node whose stage records its
// listeners, so a test can fire a stage event as konva would.

type Listener = (e: unknown) => void;

function setup() {
  let rotation = 0;
  const listeners = new Map<string, Listener[]>();
  const stage = {
    on: vi.fn((names: string, cb: Listener) => {
      for (const n of names.split(' ')) {
        const key = n.split('.')[0];
        listeners.set(key, [...(listeners.get(key) ?? []), cb]);
      }
    }),
    off: vi.fn((names: string, cb: Listener) => {
      for (const n of names.split(' ')) {
        const key = n.split('.')[0];
        listeners.set(key, (listeners.get(key) ?? []).filter((l) => l !== cb));
      }
    }),
  };
  const node = {
    x: () => 100,
    y: () => 100,
    scaleX: vi.fn().mockReturnValue(1),
    scaleY: vi.fn().mockReturnValue(1),
    rotation: vi.fn((r?: number) => {
      if (r !== undefined) rotation = r;
      return rotation;
    }),
    getLayer: () => ({ batchDraw: () => {} }),
    getStage: () => stage,
  };
  const nodeRef = { current: node as unknown as Konva.Image } as React.RefObject<Konva.Image>;
  const onTransformEnd: Mock = vi.fn();
  const hook = renderHook(() =>
    useMultiTouchGestures({ nodeRef, onTransformEnd, snapRotation: false, enabled: true }),
  );
  const fireStage = (type: string, e: unknown) => {
    for (const l of listeners.get(type) ?? []) l(e);
  };
  return { hook, node, stage, listeners, onTransformEnd, fireStage };
}

const touches = (pts: [number, number][]) => pts.map(([clientX, clientY]) => ({ clientX, clientY }));
const ev = (pts: [number, number][], target: unknown = 'stage') =>
  ({ evt: { touches: touches(pts), preventDefault: () => {} }, cancelBubble: false, target }) as never;

describe('useMultiTouchGestures, fingers off the node', () => {
  it('follows the fingers moved off the node and saves the turn when they are lifted off it', () => {
    const { hook, node, onTransformEnd, fireStage } = setup();
    act(() => { hook.result.current.handlers.onTouchStart(ev([[0, 0], [100, 0]], node)); });

    // The fingers now off the node: konva hands the move to the stage.
    act(() => { fireStage('touchmove', ev([[0, 0], [0, 100]])); });
    expect(node.rotation()).toBeCloseTo(90, 6);

    act(() => { fireStage('touchend', ev([])); });
    expect(onTransformEnd).toHaveBeenCalledTimes(1);
    expect(onTransformEnd).toHaveBeenCalledWith({ x: 100, y: 100, scaleX: 1, scaleY: 1, rotation: 90 });
    expect(hook.result.current.isMultiTouchActive).toBe(false);
  });

  it('saves the gesture once when the lifting reaches both the node and the stage', () => {
    const { hook, node, onTransformEnd, fireStage } = setup();
    act(() => { hook.result.current.handlers.onTouchStart(ev([[0, 0], [100, 0]], node)); });
    act(() => { hook.result.current.handlers.onTouchMove(ev([[0, 0], [0, 100]], node)); });

    // Lifted on the node: konva fires it there, then bubbles it to the stage.
    const end = ev([], node);
    act(() => {
      hook.result.current.handlers.onTouchEnd(end);
      fireStage('touchend', end);
    });
    expect(onTransformEnd).toHaveBeenCalledTimes(1);
    expect(onTransformEnd.mock.calls[0][0].rotation).toBeCloseTo(90, 6);
  });

  it('stops listening on the stage once the gesture ends', () => {
    const { hook, node, listeners, onTransformEnd, fireStage } = setup();
    expect(listeners.get('touchend') ?? []).toHaveLength(0);
    act(() => { hook.result.current.handlers.onTouchStart(ev([[0, 0], [100, 0]], node)); });
    expect(listeners.get('touchend')).toHaveLength(1);
    act(() => { fireStage('touchend', ev([])); });
    expect(listeners.get('touchend')).toHaveLength(0);
    expect(listeners.get('touchmove')).toHaveLength(0);
    act(() => { fireStage('touchend', ev([])); });
    expect(onTransformEnd).toHaveBeenCalledTimes(1);
  });
});
