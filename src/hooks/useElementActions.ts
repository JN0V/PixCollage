import { useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { CanvasElement, ImageElement, TempCropData } from '../types/canvas';

interface UseElementActionsProps {
  elements: CanvasElement[];
  setElements: React.Dispatch<React.SetStateAction<CanvasElement[]>>;
  selectedId: string | null;
  setSelectedId: React.Dispatch<React.SetStateAction<string | null>>;
  setIsCropping: React.Dispatch<React.SetStateAction<boolean>>;
  tempCropData: TempCropData | null;
  setTempCropData: React.Dispatch<React.SetStateAction<TempCropData | null>>;
  /** Shows a short message, here when a crop fails. */
  setToast?: (message: string) => void;
}

export const useElementActions = ({
  elements,
  setElements,
  selectedId,
  setSelectedId,
  setIsCropping,
  tempCropData,
  setTempCropData,
  setToast,
}: UseElementActionsProps) => {
  const { t } = useTranslation();
  // The photo's angle when crop mode began, kept by the hook itself until
  // crop mode ends: the red box hands back only its place and size, so the
  // box data cannot be trusted to carry it.
  const cropRotationRef = useRef(0);
  // Whether crop mode is on, and a count that changes each time it begins
  // or ends: a crop still being made when crop mode ended ("Cancel", or a
  // first "Apply" that finished) leaves the photo alone.
  const cropActiveRef = useRef(false);
  const cropSessionRef = useRef(0);
  // A crop is being made: a second "Apply" waits for it, adding nothing.
  const cropApplyingRef = useRef(false);
  // The photo crop mode began on: "Apply", "Cancel" and a failed crop act
  // on it, never on whatever is selected when they run (issue #99).
  const cropIdRef = useRef<string | null>(null);

  // Ends crop mode for the hook: what it kept from startCrop is let go.
  const endCropSession = useCallback(() => {
    cropActiveRef.current = false;
    cropApplyingRef.current = false;
    cropSessionRef.current += 1;
    cropRotationRef.current = 0;
    cropIdRef.current = null;
  }, []);

  // Delete selected element
  const handleDelete = useCallback(() => {
    if (selectedId) {
      setElements(elements.filter(el => el.id !== selectedId));
      setSelectedId(null);
    }
  }, [selectedId, elements, setElements, setSelectedId]);

  // Clear all elements
  const handleClear = useCallback(() => {
    setElements([]);
    setSelectedId(null);
  }, [setElements, setSelectedId]);

  // Z-order: Bring to front
  const bringToFront = useCallback(() => {
    if (!selectedId) return;
    const maxZIndex = Math.max(...elements.map(el => el.zIndex));
    setElements(elements.map(el =>
      el.id === selectedId ? { ...el, zIndex: maxZIndex + 1 } : el
    ));
  }, [selectedId, elements, setElements]);

  // Z-order: Bring forward
  const bringForward = useCallback(() => {
    if (!selectedId) return;
    const selected = elements.find(el => el.id === selectedId);
    if (!selected) return;
    
    const higher = elements
      .filter(el => el.zIndex > selected.zIndex)
      .sort((a, b) => a.zIndex - b.zIndex);
    
    if (higher.length > 0) {
      const nextZIndex = higher[0].zIndex;
      setElements(elements.map(el => {
        if (el.id === selectedId) return { ...el, zIndex: nextZIndex };
        if (el.id === higher[0].id) return { ...el, zIndex: selected.zIndex };
        return el;
      }));
    }
  }, [selectedId, elements, setElements]);

  // Z-order: Send backward
  const sendBackward = useCallback(() => {
    if (!selectedId) return;
    const selected = elements.find(el => el.id === selectedId);
    if (!selected) return;
    
    const lower = elements
      .filter(el => el.zIndex < selected.zIndex)
      .sort((a, b) => b.zIndex - a.zIndex);
    
    if (lower.length > 0) {
      const prevZIndex = lower[0].zIndex;
      setElements(elements.map(el => {
        if (el.id === selectedId) return { ...el, zIndex: prevZIndex };
        if (el.id === lower[0].id) return { ...el, zIndex: selected.zIndex };
        return el;
      }));
    }
  }, [selectedId, elements, setElements]);

  // Z-order: Send to back
  const sendToBack = useCallback(() => {
    if (!selectedId) return;
    const minZIndex = Math.min(...elements.map(el => el.zIndex));
    setElements(elements.map(el =>
      el.id === selectedId ? { ...el, zIndex: minZIndex - 1 } : el
    ));
  }, [selectedId, elements, setElements]);

  // Crop: Start crop mode
  // tempCropData uses ABSOLUTE canvas coordinates (not relative to image)
  // If image is rotated, we temporarily reset rotation to 0 for crop mode
  const startCrop = useCallback(() => {
    const selectedImage = elements.find(el => el.id === selectedId && el.type === 'image') as ImageElement | undefined;
    if (!selectedImage) return;
    
    // If image is rotated, reset rotation to 0 for easier cropping;
    // the hook keeps the angle to give it back when crop mode ends.
    cropRotationRef.current = selectedImage.rotation;
    cropIdRef.current = selectedImage.id;
    cropActiveRef.current = true;
    cropApplyingRef.current = false;
    cropSessionRef.current += 1;
    if (selectedImage.rotation !== 0) {
      // Calculate the center of the rotated image
      const imgWidth = selectedImage.width * selectedImage.scaleX;
      const imgHeight = selectedImage.height * selectedImage.scaleY;
      const centerX = selectedImage.x + imgWidth / 2;
      const centerY = selectedImage.y + imgHeight / 2;
      
      // Update the image to have 0 rotation (keep it centered)
      const newX = centerX - imgWidth / 2;
      const newY = centerY - imgHeight / 2;
      
      setElements(elements.map(el =>
        el.id === selectedId
          ? { ...el, x: newX, y: newY, rotation: 0 } as CanvasElement
          : el
      ));
      
      setIsCropping(true);
      setTempCropData({
        x: newX,
        y: newY,
        width: imgWidth,
        height: imgHeight,
      });
    } else {
      setIsCropping(true);
      // Initialize crop rect at image position with image dimensions
      setTempCropData({
        x: selectedImage.x,
        y: selectedImage.y,
        width: selectedImage.width * selectedImage.scaleX,
        height: selectedImage.height * selectedImage.scaleY,
      });
    }
  }, [selectedId, elements, setIsCropping, setTempCropData, setElements]);

  // Crop: end crop mode leaving the photo as it was (its rotation back),
  // with a message saying the crop failed.
  const failCrop = useCallback((reason: unknown) => {
    console.error('[CROP] Crop failed:', reason);
    const originalRotation = cropRotationRef.current;
    const croppedId = cropIdRef.current ?? selectedId;
    if (originalRotation !== 0 && croppedId) {
      setElements(prev => prev.map(el =>
        el.id === croppedId ? { ...el, rotation: originalRotation } as CanvasElement : el
      ));
    }
    endCropSession();
    setToast?.(t('toast.cropFailed'));
    setIsCropping(false);
    setTempCropData(null);
  }, [selectedId, setElements, setToast, t, setIsCropping, setTempCropData, endCropSession]);

  // Crop: Apply crop
  // tempCropData contains ABSOLUTE canvas coordinates
  const applyCrop = useCallback(() => {
    // The photo crop mode began on, whatever is selected now
    const croppedId = cropIdRef.current ?? selectedId;
    if (!tempCropData || !croppedId) {
      console.log('[CROP] Missing tempCropData or selectedId');
      return;
    }
    
    const selectedImage = elements.find(el => el.id === croppedId && el.type === 'image') as ImageElement | undefined;
    if (!selectedImage) {
      console.log('[CROP] No selected image found');
      return;
    }
    // Crop mode already ended, or a crop is being made: a second press
    // (or a press on a stale button) changes nothing.
    if (!cropActiveRef.current || cropApplyingRef.current) {
      console.log('[CROP] No crop to apply, or one is being made');
      return;
    }
    // The angle and crop mode this crop belongs to, kept for when its
    // picture is ready.
    const originalRotation = cropRotationRef.current;
    const session = cropSessionRef.current;
    const isCurrent = () => cropSessionRef.current === session;

    // Keep only the part of the red box that lies on the photo: the box may
    // be stretched far outside it, where the photo has no pixel to give.
    const shownWidth = selectedImage.width * selectedImage.scaleX;
    const shownHeight = selectedImage.height * selectedImage.scaleY;
    const left = Math.max(tempCropData.x, selectedImage.x);
    const top = Math.max(tempCropData.y, selectedImage.y);
    const right = Math.min(tempCropData.x + tempCropData.width, selectedImage.x + shownWidth);
    const bottom = Math.min(tempCropData.y + tempCropData.height, selectedImage.y + shownHeight);
    const boxWidth = right - left;
    const boxHeight = bottom - top;
    if (!(boxWidth > 0 && boxHeight > 0)) {
      failCrop('the crop box does not cover the photo');
      return;
    }

    // Convert to source image coordinates (before scaling), within the photo
    const sx = Math.max(0, (left - selectedImage.x) / selectedImage.scaleX);
    const sy = Math.max(0, (top - selectedImage.y) / selectedImage.scaleY);
    const sw = Math.min(selectedImage.width - sx, boxWidth / selectedImage.scaleX);
    const sh = Math.min(selectedImage.height - sy, boxHeight / selectedImage.scaleY);

    // Use the original image directly instead of creating a new one
    const sourceImage = selectedImage.image;

    // Draw the area at the photo's own resolution, not at its size on the
    // canvas: the cropped picture keeps every pixel of the original area,
    // and no more than the photo has there.
    const pixelWidth = Math.max(1, Math.round(sw));
    const pixelHeight = Math.max(1, Math.round(sh));
    // Scale that shows the new picture at the cropped area's size on the canvas
    const newScaleX = boxWidth / pixelWidth;
    const newScaleY = boxHeight / pixelHeight;

    try {
      const canvas = document.createElement('canvas');
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        failCrop('no 2D context for a ' + pixelWidth + '×' + pixelHeight + ' canvas');
        return;
      }

      ctx.drawImage(sourceImage, sx, sy, sw, sh, 0, 0, pixelWidth, pixelHeight);

      cropApplyingRef.current = true;
      canvas.toBlob((blob) => {
        // Crop mode ended meanwhile ("Cancel"): the photo stays as it left it
        if (!isCurrent()) return;
        if (!blob) {
          failCrop('the browser made no picture of the crop');
          return;
        }
        
        const url = URL.createObjectURL(blob);
        const croppedImage = new window.Image();
        croppedImage.onload = () => {
          URL.revokeObjectURL(url);
          if (!isCurrent()) return;
          // Give the photo back the angle it had before crop mode. It
          // turns around its top-left corner (x, y): the kept part's corner,
          // dx, dy from it in crop mode, is turned with it so the kept part
          // is drawn where it was before "Crop".
          endCropSession();
          const angle = (originalRotation * Math.PI) / 180;
          const dx = left - selectedImage.x;
          const dy = top - selectedImage.y;
          const newX = selectedImage.x + dx * Math.cos(angle) - dy * Math.sin(angle);
          const newY = selectedImage.y + dx * Math.sin(angle) + dy * Math.cos(angle);

          setElements(elements.map(el =>
            el.id === croppedId
              ? {
                  ...el,
                  image: croppedImage,
                  // The kept part's corner, turned with the photo
                  x: newX,
                  y: newY,
                  width: pixelWidth,
                  height: pixelHeight,
                  scaleX: newScaleX,
                  scaleY: newScaleY,
                  rotation: originalRotation, // Restore original rotation
                } as CanvasElement
              : el
          ));
          setIsCropping(false);
          setTempCropData(null);
        };
        croppedImage.onerror = (e) => {
          URL.revokeObjectURL(url);
          if (!isCurrent()) return;
          failCrop(e);
        };
        croppedImage.src = url;
      }, 'image/png');
    } catch (e) {
      if (isCurrent()) failCrop(e);
    }
  }, [tempCropData, selectedId, elements, setElements, setIsCropping, setTempCropData, failCrop, endCropSession]);

  // Crop: Cancel crop - restore original rotation if it was changed
  const cancelCrop = useCallback(() => {
    // If crop mode set the photo straight, give it its angle back. A crop
    // still being made is dropped: the photo is left as before "Crop".
    const originalRotation = cropActiveRef.current ? cropRotationRef.current : 0;
    const croppedId = cropIdRef.current ?? selectedId;
    endCropSession();
    if (originalRotation !== 0 && croppedId) {
      const selectedImage = elements.find(el => el.id === croppedId && el.type === 'image') as ImageElement | undefined;
      if (selectedImage) {
        // Calculate center and restore rotation
        const imgWidth = selectedImage.width * selectedImage.scaleX;
        const imgHeight = selectedImage.height * selectedImage.scaleY;
        const centerX = selectedImage.x + imgWidth / 2;
        const centerY = selectedImage.y + imgHeight / 2;
        const newX = centerX - imgWidth / 2;
        const newY = centerY - imgHeight / 2;
        
        setElements(elements.map(el =>
          el.id === croppedId
            ? { ...el, x: newX, y: newY, rotation: originalRotation } as CanvasElement
            : el
        ));
      }
    }
    setIsCropping(false);
    setTempCropData(null);
  }, [setIsCropping, setTempCropData, selectedId, elements, setElements, endCropSession]);

  return {
    handleDelete,
    handleClear,
    bringToFront,
    bringForward,
    sendBackward,
    sendToBack,
    startCrop,
    applyCrop,
    cancelCrop,
  };
};
