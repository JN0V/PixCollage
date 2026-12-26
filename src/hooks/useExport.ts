import { useState, useCallback } from 'react';
import { Capacitor } from '@capacitor/core';
import Konva from 'konva';
import type { GridMode } from './useGrid';

// Share of a text's font size drawn outside Konva's box of it, on each side:
// accents above, tails below (about 0.1 to 0.2 of the font size by font).
// Used only where the letters' ink cannot be measured.
const TEXT_OVERHANG = 0.25;

// Room, in canvas pixels, kept around a text's measured ink for the
// anti-aliased edge of its letters.
const INK_EDGE = 1;

interface Rect { x: number; y: number; width: number; height: number }

// The part of the canvas a text's letters are drawn on, as measured from its
// font (accents, tails and italic overhangs, which Konva's box leaves out),
// joined with its box, in the canvas's pixels. Null where the browser gives
// no glyph metrics (or Konva draws in its legacy mode): the caller then keeps
// a share of the font size instead.
export const measureTextInk = (node: Konva.Shape, box: Rect): Rect | null => {
  if (typeof TextMetrics === 'undefined' || !('actualBoundingBoxAscent' in TextMetrics.prototype)) return null;
  if (Konva.legacyTextRendering) return null;
  const text = node as Konva.Text;
  if (typeof text.measureSize !== 'function' || typeof text.getAbsoluteTransform !== 'function' || !Array.isArray(text.textArr)) return null;
  try {
    // The layout of Konva.Text's _sceneFunc: each line's baseline and start.
    const lines = text.textArr;
    const padding = text.padding();
    const lineHeightPx = text.lineHeight() * text.fontSize();
    const totalWidth = text.getWidth();
    const align = text.align();
    const verticalAlign = text.verticalAlign();
    const m = text.measureSize('M');
    const baseline0 = (m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2 + lineHeightPx / 2;
    let alignY = 0;
    if (verticalAlign === 'middle') alignY = (text.getHeight() - lines.length * lineHeightPx - padding * 2) / 2;
    else if (verticalAlign === 'bottom') alignY = text.getHeight() - lines.length * lineHeightPx - padding * 2;

    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    lines.forEach((line, n) => {
      if (!line.text) return;
      let startX = padding;
      if (align === 'right') startX += totalWidth - line.width - padding * 2;
      else if (align === 'center') startX += (totalWidth - line.width - padding * 2) / 2;
      const baseline = padding + alignY + baseline0 + n * lineHeightPx;
      const ink = text.measureSize(line.text);
      left = Math.min(left, startX - ink.actualBoundingBoxLeft);
      right = Math.max(right, startX + ink.actualBoundingBoxRight);
      top = Math.min(top, baseline - ink.actualBoundingBoxAscent);
      bottom = Math.max(bottom, baseline + ink.actualBoundingBoxDescent);
    });
    if (![left, top, right, bottom].every(isFinite)) return box;

    // Into the canvas's pixels: position, scale and rotation as drawn.
    const tr = text.getAbsoluteTransform();
    const corners = [
      tr.point({ x: left, y: top }),
      tr.point({ x: right, y: top }),
      tr.point({ x: left, y: bottom }),
      tr.point({ x: right, y: bottom }),
    ];
    const xs = corners.map((p) => p.x);
    const ys = corners.map((p) => p.y);
    const inkLeft = Math.min(...xs) - INK_EDGE;
    const inkTop = Math.min(...ys) - INK_EDGE;
    const inkRight = Math.max(...xs) + INK_EDGE;
    const inkBottom = Math.max(...ys) + INK_EDGE;
    if (![inkLeft, inkTop, inkRight, inkBottom].every(isFinite)) return null;
    const x = Math.min(box.x, inkLeft);
    const y = Math.min(box.y, inkTop);
    return {
      x,
      y,
      width: Math.max(box.x + box.width, inkRight) - x,
      height: Math.max(box.y + box.height, inkBottom) - y,
    };
  } catch {
    return null;
  }
};

interface UseExportProps {
  stageRef: React.RefObject<Konva.Stage | null>;
  canvasSize: { width: number; height: number };
  gridMode: GridMode;
  selectedId: string | null;
  setSelectedId: (id: string | null) => void;
  setToast: (message: string) => void;
  t: (key: string, options?: Record<string, unknown>) => string;
}

interface UseExportReturn {
  isExporting: boolean;
  exportProgress: number;
  handleExport: () => Promise<void>;
}

export const useExport = ({
  stageRef,
  canvasSize,
  gridMode,
  selectedId,
  setSelectedId,
  setToast,
  t,
}: UseExportProps): UseExportReturn => {
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);

  const handleExport = useCallback(async () => {
    if (!stageRef.current) return;
    
    setIsExporting(true);
    setExportProgress(5);
    
    // Temporarily deselect to hide controls
    const previousSelection = selectedId;
    setSelectedId(null);
    
    await new Promise(resolve => setTimeout(resolve, 100));
    setExportProgress(15);
    
    await new Promise(resolve => setTimeout(resolve, 50));
    setExportProgress(25);
    
    // Wait for controls to be hidden
    setTimeout(async () => {
      const stage = stageRef.current!;
      let exportOptions: { 
        pixelRatio: number; 
        mimeType: string; 
        x?: number; 
        y?: number; 
        width?: number; 
        height?: number;
      } = {
        pixelRatio: 2,
        mimeType: 'image/png',
      };

      setExportProgress(35);
      
      // In grid mode, always export full canvas. In free mode, crop to content:
      // photos and stickers are Image nodes, texts and emojis are Text nodes.
      // With no photo nor sticker (no Image node), the whole canvas is saved.
      if (gridMode === 'free') {
        const contentNodes = (stage.find('Image, Text') as Konva.Shape[])
          .filter((node) => node.visible());
        const hasImage = contentNodes.some((node) => node.getClassName() === 'Image');
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

        // The photos' (and stickers') own bounds: room around a text is kept
        // only on the sides where the text goes past them, so a text inside a
        // photo adds no empty strip at the photo's edge.
        let imgMinX = Infinity, imgMinY = Infinity, imgMaxX = -Infinity, imgMaxY = -Infinity;
        if (hasImage) contentNodes.forEach((node) => {
          if (node.getClassName() !== 'Image') return;
          const r = node.getClientRect({ skipStroke: true, skipShadow: true });
          imgMinX = Math.min(imgMinX, r.x);
          imgMinY = Math.min(imgMinY, r.y);
          imgMaxX = Math.max(imgMaxX, r.x + r.width);
          imgMaxY = Math.max(imgMaxY, r.y + r.height);
        });

        if (hasImage) contentNodes.forEach((node) => {
          const r = node.getClientRect({ skipStroke: true, skipShadow: true });
          // Konva's box of a text is one font size high per line: accents
          // and tails (É, p, y) and italic overhangs are drawn outside it.
          // Where the font's metrics are known, keep its letters' ink as
          // measured, whatever the font, style or distance to a photo.
          const ink = node.getClassName() === 'Text' ? measureTextInk(node, r) : null;
          if (ink) {
            minX = Math.min(minX, ink.x);
            minY = Math.min(minY, ink.y);
            maxX = Math.max(maxX, ink.x + ink.width);
            maxY = Math.max(maxY, ink.y + ink.height);
            return;
          }
          // Else grow the box by a share of the font size, as drawn on the
          // canvas, on each side where the box goes past the photos.
          let m = 0;
          if (node.getClassName() === 'Text') {
            const text = node as Konva.Text;
            const s = typeof text.getAbsoluteScale === 'function' ? text.getAbsoluteScale() : { x: 1, y: 1 };
            const scale = Math.max(Math.abs(s.x), Math.abs(s.y));
            const fontSize = typeof text.fontSize === 'function' ? text.fontSize() * scale : r.height;
            m = TEXT_OVERHANG * fontSize;
          }
          const left = r.x, top = r.y, right = r.x + r.width, bottom = r.y + r.height;
          minX = Math.min(minX, left < imgMinX ? left - m : left);
          minY = Math.min(minY, top < imgMinY ? top - m : top);
          maxX = Math.max(maxX, right > imgMaxX ? right + m : right);
          maxY = Math.max(maxY, bottom > imgMaxY ? bottom + m : bottom);
        });

        if (isFinite(minX) && isFinite(minY) && isFinite(maxX) && isFinite(maxY)) {
          const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));
          const x = clamp(minX, 0, stage.width());
          const y = clamp(minY, 0, stage.height());
          const w = clamp(maxX, 0, stage.width()) - x;
          const h = clamp(maxY, 0, stage.height()) - y;
          if (w > 0 && h > 0) {
            exportOptions = { ...exportOptions, x, y, width: w, height: h };
          }
        }
      } else {
        // Grid mode: export full canvas with exact dimensions
        exportOptions = {
          ...exportOptions,
          x: 0,
          y: 0,
          width: canvasSize.width,
          height: canvasSize.height
        };
      }

      setExportProgress(45);
      await new Promise(resolve => setTimeout(resolve, 50));
      setExportProgress(55);
      
      const uri = stage.toDataURL(exportOptions);
      
      setExportProgress(75);
      await new Promise(resolve => setTimeout(resolve, 50));
      setExportProgress(85);

      if (Capacitor.isNativePlatform()) {
        try {
          setExportProgress(90);
          const { Share } = await import('@capacitor/share');
          await Share.share({ title: 'Export PNG', url: uri });
          setToast(t('toast.exportReady'));
        } catch {
          try {
            const base64 = uri.split(',')[1] || '';
            const { Filesystem, Directory } = await import('@capacitor/filesystem');
            const name = `collage-${Date.now()}.png`;
            await Filesystem.writeFile({
              path: name,
              data: base64,
              directory: Directory.Documents,
              recursive: true,
            });
            setToast(t('toast.exportSaved', { filename: name }));
          } catch {
            setToast(t('toast.exportUnavailable'));
          }
        } finally {
          setExportProgress(100);
          setTimeout(() => {
            setIsExporting(false);
            setExportProgress(0);
          }, 500);
        }
      } else {
        setExportProgress(90);
        const link = document.createElement('a');
        link.download = `collage-${Date.now()}.png`;
        link.href = uri;
        link.click();
        setToast(t('toast.exportDownloaded'));
        setExportProgress(100);
        setTimeout(() => {
          setIsExporting(false);
          setExportProgress(0);
        }, 500);
      }
      
      // Restore selection
      setSelectedId(previousSelection);
    }, 200);
  }, [stageRef, canvasSize, gridMode, selectedId, setSelectedId, setToast, t]);

  return {
    isExporting,
    exportProgress,
    handleExport,
  };
};
