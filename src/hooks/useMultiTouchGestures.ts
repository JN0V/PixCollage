import { useCallback, useEffect, useRef, useState } from 'react';
import Konva from 'konva';
import { logger } from '../utils/logger';

interface MultiTouchState {
  isActive: boolean;
  startDistance: number | null;
  startRotation: number | null;
  initialScale: { x: number; y: number };
  initialRotation: number;
}

interface UseMultiTouchGesturesProps {
  nodeRef: React.RefObject<Konva.Image | Konva.Text | null>;
  onTransformEnd: (transform: {
    x: number;
    y: number;
    scaleX: number;
    scaleY: number;
    rotation: number;
  }) => void;
  snapRotation?: boolean;
  enabled?: boolean;
}

const getTouchDistance = (touch1: Touch, touch2: Touch): number => {
  const dx = touch1.clientX - touch2.clientX;
  const dy = touch1.clientY - touch2.clientY;
  return Math.sqrt(dx * dx + dy * dy);
};

const getTouchAngle = (touch1: Touch, touch2: Touch): number => {
  return Math.atan2(touch2.clientY - touch1.clientY, touch2.clientX - touch1.clientX) * 180 / Math.PI;
};

const snapToGrid = (rotation: number): number => {
  const snapAngles = [0, 90, 180, 270, 360];
  const normalized = ((rotation % 360) + 360) % 360;
  
  let closestAngle = snapAngles[0];
  let minDiff = Math.abs(normalized - snapAngles[0]);
  
  for (const angle of snapAngles) {
    const diff = Math.abs(normalized - angle);
    if (diff < minDiff) {
      minDiff = diff;
      closestAngle = angle;
    }
  }
  
  return minDiff < 15 ? closestAngle : rotation;
};

export const useMultiTouchGestures = ({
  nodeRef,
  onTransformEnd,
  snapRotation = true,
  enabled = true,
}: UseMultiTouchGesturesProps) => {
  const [state, setState] = useState<MultiTouchState>({
    isActive: false,
    startDistance: null,
    startRotation: null,
    initialScale: { x: 1, y: 1 },
    initialRotation: 0,
  });
  // Whether a two-finger gesture is running, set at once (not on the
  // next render), so that its end is saved once even when the touchend
  // reaches both the node and the stage.
  const activeRef = useRef(false);

  const handleTouchStart = useCallback((e: Konva.KonvaEventObject<TouchEvent>) => {
    if (!enabled) return;
    
    const evt = e.evt as TouchEvent;
    logger.gesture(`TouchStart - fingers: ${evt.touches.length}, wasActive: ${state.isActive}`);

    // Si multi-touch était actif mais qu'on a maintenant moins de 2 doigts, terminer le multi-touch
    if (state.isActive && evt.touches.length < 2) {
      logger.gesture('Multi-touch RESET - not enough fingers');
      activeRef.current = false;
      setState({
        isActive: false,
        startDistance: null,
        startRotation: null,
        initialScale: { x: 1, y: 1 },
        initialRotation: 0,
      });
      return;
    }

    // Multi-touch détecté (2+ doigts)
    if (evt.touches.length === 2) {
      evt.preventDefault();
      e.cancelBubble = true; // Empêcher la propagation

      const node = nodeRef.current;
      if (!node) return;

      const touch1 = evt.touches[0];
      const touch2 = evt.touches[1];
      const distance = getTouchDistance(touch1, touch2);
      const angle = getTouchAngle(touch1, touch2);

      activeRef.current = true;
      logger.gesture(`Multi-touch START - distance: ${distance.toFixed(0)} angle: ${angle.toFixed(1)}`);

      setState({
        isActive: true,
        startDistance: distance,
        startRotation: angle,
        initialScale: { x: node.scaleX(), y: node.scaleY() },
        initialRotation: node.rotation(),
      });
    }
  }, [enabled, nodeRef, state.isActive]);

  const handleTouchMove = useCallback((e: Konva.KonvaEventObject<TouchEvent>) => {
    if (!enabled || !state.isActive) return;

    const evt = e.evt as TouchEvent;

    if (evt.touches.length === 2) {
      evt.preventDefault();
      e.cancelBubble = true;

      const node = nodeRef.current;
      if (!node || state.startDistance === null || state.startRotation === null) return;

      const touch1 = evt.touches[0];
      const touch2 = evt.touches[1];

      // Pinch to zoom
      const currentDistance = getTouchDistance(touch1, touch2);
      const scale = currentDistance / state.startDistance;
      node.scaleX(state.initialScale.x * scale);
      node.scaleY(state.initialScale.y * scale);

      // Rotation
      const currentRotation = getTouchAngle(touch1, touch2);
      const rotationDelta = currentRotation - state.startRotation;
      node.rotation(state.initialRotation + rotationDelta);

      node.getLayer()?.batchDraw();
    }
  }, [enabled, state, nodeRef]);

  const handleTouchEnd = useCallback((e: Konva.KonvaEventObject<TouchEvent>) => {
    if (!enabled) return;

    const evt = e.evt as TouchEvent;
    logger.gesture(`TouchEnd - remaining: ${evt.touches.length} wasActive: ${state.isActive}`);

    // Fin du geste multi-touch dès qu'on passe SOUS 2 doigts
    if (state.isActive && activeRef.current && evt.touches.length < 2) {
      activeRef.current = false;
      const node = nodeRef.current;
      if (node) {
        let rotation = node.rotation();

        // Snap rotation
        if (snapRotation) {
          const snapped = snapToGrid(rotation);
          if (snapped !== rotation) {
            rotation = snapped;
            node.rotation(rotation);
            logger.gesture(`Rotation snapped to: ${rotation}`);
          }
        }

        logger.gesture('Multi-touch END - Saving transform');
        onTransformEnd({
          x: node.x(),
          y: node.y(),
          scaleX: node.scaleX(),
          scaleY: node.scaleY(),
          rotation,
        });
      }

      // Reset state
      setState({
        isActive: false,
        startDistance: null,
        startRotation: null,
        initialScale: { x: 1, y: 1 },
        initialRotation: 0,
      });
    }
  }, [enabled, state.isActive, nodeRef, snapRotation, onTransformEnd]);

  // The fingers may leave the node while they turn or pinch it (it turns
  // around its top-left corner, not around them): konva then hands their
  // moves and their lifting to the stage, not to the node. While the
  // gesture runs, listen on the stage too, so that it follows the fingers
  // and is saved whenever it ends, wherever the fingers are lifted.
  const moveRef = useRef(handleTouchMove);
  const endRef = useRef(handleTouchEnd);
  moveRef.current = handleTouchMove;
  endRef.current = handleTouchEnd;
  useEffect(() => {
    if (!state.isActive) return;
    const node = nodeRef.current;
    // A node not drawn on a stage (yet) has nothing beyond itself to hear.
    const stage = typeof node?.getStage === 'function' ? node.getStage() : null;
    if (!stage) return;
    const onMove = (e: Konva.KonvaEventObject<TouchEvent>) => {
      if (e.target === nodeRef.current) return;
      moveRef.current(e);
    };
    const onEnd = (e: Konva.KonvaEventObject<TouchEvent>) => endRef.current(e);
    stage.on('touchmove.multitouch', onMove);
    stage.on('touchend.multitouch touchcancel.multitouch', onEnd);
    return () => {
      stage.off('touchmove.multitouch', onMove);
      stage.off('touchend.multitouch touchcancel.multitouch', onEnd);
    };
  }, [state.isActive, nodeRef]);

  return {
    isMultiTouchActive: state.isActive,
    handlers: {
      onTouchStart: handleTouchStart,
      onTouchMove: handleTouchMove,
      onTouchEnd: handleTouchEnd,
    },
  };
};
