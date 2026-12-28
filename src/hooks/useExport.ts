import { useState, useCallback } from 'react';
import { Capacitor } from '@capacitor/core';
import Konva from 'konva';
import type { GridMode } from './useGrid';

// Share of a text's font size kept beyond Konva's box of it, on each side
// where the text goes past the photos: room for accents above, tails below
// (about 0.1 to 0.2 of the font size by font) and a margin to the image's
// edge.
const TEXT_OVERHANG = 0.25;

// Room, in canvas pixels, kept around a text's measured ink for the
// anti-aliased edge of its letters.
const INK_EDGE = 1;

// The longest side, in px, of the image saved in free mode when its content
// is smaller than that at pixelRatio 2: a full 1080×1080 canvas's size today,
// twice the width of a 1080 px phone screen.
const FREE_EXPORT_SIDE = 2160;

// The pixel ratio that draws a side of `longest` canvas px FREE_EXPORT_SIDE
// px long. Konva sizes its canvas to side × ratio, which the browser cuts to
// a whole number: 2160 ÷ 535 × 535 is 2159.99…, saved 2159. The ratio is
// raised by the least step that brings the product to 2160.
export const freeExportRatio = (longest: number): number => {
  let ratio = FREE_EXPORT_SIDE / longest;
  for (let i = 0; i < 8 && longest * ratio < FREE_EXPORT_SIDE; i++) {
    ratio *= 1 + Number.EPSILON;
  }
  return ratio;
};

// The Konva name of the marks drawn on a grid cell with no photo (its tint
// and its "+" button). They are the editor's, not the collage's: hidden
// while the image is made, shown again after.
export const EMPTY_CELL_MARK = 'empty-cell-mark';

interface Rect { x: number; y: number; width: number; height: number }

interface InkMetrics {
  actualBoundingBoxAscent: number;
  actualBoundingBoxDescent: number;
  actualBoundingBoxLeft: number;
  actualBoundingBoxRight: number;
}

// The scale a text is drawn at in the export: its own and its parents'
// (the stage's included), times the export's pixel ratio.
const drawScale = (node: Konva.Shape, pixelRatio: number): number => {
  const s = typeof node.getAbsoluteScale === 'function' ? node.getAbsoluteScale() : { x: 1, y: 1 };
  const k = Math.max(Math.abs(s.x), Math.abs(s.y)) * pixelRatio;
  return isFinite(k) && k > 0 ? k : 1;
};

// A function giving a line's ink in the text's own units, on each side the
// larger of two measures: with its font at the size the export draws it
// (scale k), brought back to the text's size, and Konva's at the text's
// size. Glyphs grow by more than the scale at some sizes (hinting), so ink
// measured on screen can be shorter than the one drawn in the export; but
// the export draws the letters with the spacing of the size on screen, which
// the browser may round to whole pixels, so sideways the screen's measure can
// be the wider. Konva's measure alone where no canvas can be had.
const inkMeasure = (text: Konva.Text, k: number): ((line: string) => InkMetrics) => {
  const fallback = (line: string) => text.measureSize(line) as InkMetrics;
  if (k === 1 || typeof text._getContextFont !== 'function' || typeof document === 'undefined') return fallback;
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = document.createElement('canvas').getContext('2d');
  } catch {
    ctx = null;
  }
  const size = text.fontSize();
  const font = text._getContextFont();
  const sized = `${size}px`;
  if (!ctx || typeof ctx.measureText !== 'function' || !font.includes(sized)) return fallback;
  const context = ctx;
  context.font = font.replace(sized, `${size * k}px`);
  return (line: string) => {
    const screen = fallback(line);
    const ink = context.measureText(line);
    const values = [
      ink.actualBoundingBoxAscent,
      ink.actualBoundingBoxDescent,
      ink.actualBoundingBoxLeft,
      ink.actualBoundingBoxRight,
    ];
    if (!values.every((v) => typeof v === 'number' && isFinite(v))) return screen;
    const larger = (drawn: number, shown: number) =>
      typeof shown === 'number' && isFinite(shown) ? Math.max(drawn / k, shown) : drawn / k;
    return {
      actualBoundingBoxAscent: larger(ink.actualBoundingBoxAscent, screen.actualBoundingBoxAscent),
      actualBoundingBoxDescent: larger(ink.actualBoundingBoxDescent, screen.actualBoundingBoxDescent),
      actualBoundingBoxLeft: larger(ink.actualBoundingBoxLeft, screen.actualBoundingBoxLeft),
      actualBoundingBoxRight: larger(ink.actualBoundingBoxRight, screen.actualBoundingBoxRight),
    };
  };
};

// The part of the canvas a text's letters are drawn on in the export, as
// measured from its font at the size the export draws it (pixelRatio times
// its scale on the canvas) and at its size on screen, the larger of the two
// on each side: accents, tails and italic overhangs, which
// Konva's box leaves out, joined with its box, in the canvas's pixels. Null
// where the browser gives no glyph metrics (or Konva draws in its legacy
// mode): the caller then keeps a share of the font size instead.
export const measureTextInk = (node: Konva.Shape, box: Rect, pixelRatio = 1): Rect | null => {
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
    const measureInk = inkMeasure(text, drawScale(node, pixelRatio));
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
      const ink = measureInk(line.text);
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

// Whether a data url holds no image: not a string, an empty one, or one
// with nothing after its comma (`data:,`, what Chromium gives for a canvas
// too large to draw).
export const isEmptyImage = (uri: unknown): boolean => {
  if (typeof uri !== 'string' || uri === '') return true;
  const comma = uri.indexOf(',');
  return comma === -1 || uri.slice(comma + 1).trim() === '';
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
    
    // The export failed at a step (measuring the content, making the image,
    // saving the file) or gave an empty image: the window closes, the
    // collage and its selection are given back, and it is said, so that
    // another export can be tried.
    const fail = () => {
      setToast(t('toast.exportFailed'));
      setIsExporting(false);
      setExportProgress(0);
      setSelectedId(previousSelection);
    };

    const makeImage = async () => {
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
      // The background (a Rect of the canvas's size) is not content: it never
      // makes the saved rectangle larger.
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
          if (node.getClassName() !== 'Text') {
            minX = Math.min(minX, r.x);
            minY = Math.min(minY, r.y);
            maxX = Math.max(maxX, r.x + r.width);
            maxY = Math.max(maxY, r.y + r.height);
            return;
          }
          // Konva's box of a text is one font size high per line: accents
          // and tails (É, p, y) and italic overhangs are drawn outside it.
          // Where the font's metrics are known, its letters' ink is measured
          // at the size the export draws them and at the size on screen, the
          // larger of the two kept on each side; else the box stands for it.
          const text = node as Konva.Text;
          const ink = measureTextInk(node, r, exportOptions.pixelRatio) ?? r;
          // On each side where the letters (or the box) go past the photos,
          // keep a margin of a share of the font size, as drawn on the
          // canvas, beyond the box, and never less than the letters' ink;
          // on a side inside the photos, nothing is added.
          const s = typeof text.getAbsoluteScale === 'function' ? text.getAbsoluteScale() : { x: 1, y: 1 };
          const scale = Math.max(Math.abs(s.x), Math.abs(s.y));
          const fontSize = typeof text.fontSize === 'function' ? text.fontSize() * scale : r.height;
          const m = TEXT_OVERHANG * fontSize;
          const inkLeft = ink.x, inkTop = ink.y, inkRight = ink.x + ink.width, inkBottom = ink.y + ink.height;
          if (inkLeft < imgMinX) minX = Math.min(minX, inkLeft, r.x - m);
          if (inkTop < imgMinY) minY = Math.min(minY, inkTop, r.y - m);
          if (inkRight > imgMaxX) maxX = Math.max(maxX, inkRight, r.x + r.width + m);
          if (inkBottom > imgMaxY) maxY = Math.max(maxY, inkBottom, r.y + r.height + m);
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

        // Content smaller than the canvas is drawn larger, up to the size a
        // full square canvas is saved at: its longest side FREE_EXPORT_SIDE
        // px, never below pixelRatio 2, so no image is larger than today's.
        // The rectangle above is kept as measured at pixelRatio 2.
        const longest = Math.max(
          exportOptions.width ?? stage.width(),
          exportOptions.height ?? stage.height(),
        );
        if (isFinite(longest) && longest > 0) {
          exportOptions = { ...exportOptions, pixelRatio: Math.max(2, freeExportRatio(longest)) };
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
      
      // Hide the marks of empty cells for the image only, and show them
      // again after, also when making the image fails.
      const marks = (typeof stage.find === 'function' ? stage.find(`.${EMPTY_CELL_MARK}`) : [])
        .filter((node) => node.visible());
      marks.forEach((node) => node.visible(false));
      let uri: string;
      try {
        uri = stage.toDataURL(exportOptions);
      } finally {
        marks.forEach((node) => node.visible(true));
      }
      // A canvas the browser cannot draw (too large, for instance) gives an
      // empty image in Chromium, `data:,`, without throwing: no file is
      // saved nor shared for it.
      if (isEmptyImage(uri)) {
        fail();
        return;
      }
      
      setExportProgress(75);
      await new Promise(resolve => setTimeout(resolve, 50));
      setExportProgress(85);

      if (Capacitor.isNativePlatform()) {
        const base64 = uri.split(',')[1] || '';
        const name = `collage-${Date.now()}.png`;
        try {
          setExportProgress(90);
          // Android's share plugin takes files and web links, not a data
          // url: write the PNG in the cache, then share that file.
          const { Filesystem, Directory } = await import('@capacitor/filesystem');
          const { uri: fileUri } = await Filesystem.writeFile({
            path: name,
            data: base64,
            directory: Directory.Cache,
          });
          const { Share } = await import('@capacitor/share');
          await Share.share({ title: 'Export PNG', files: [fileUri] });
          setToast(t('toast.exportReady'));
        } catch {
          try {
            const { Filesystem, Directory } = await import('@capacitor/filesystem');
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
    };

    // Wait for controls to be hidden; a throw at any step is a failure.
    setTimeout(() => {
      makeImage().catch(fail);
    }, 200);
  }, [stageRef, canvasSize, gridMode, selectedId, setSelectedId, setToast, t]);

  return {
    isExporting,
    exportProgress,
    handleExport,
  };
};
