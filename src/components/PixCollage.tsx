import { useState, useCallback, useRef, useEffect, useLayoutEffect, useMemo } from 'react';
import { useDebounce } from '../hooks/useDebounce';
import { Stage, Layer, Rect } from 'react-konva';
import { useDropzone } from 'react-dropzone';
import { useTranslation } from 'react-i18next';
import { PhotoIcon, LanguageIcon } from '@heroicons/react/24/outline';
import Konva from 'konva';
import { ImageElement as ImageComponent } from './canvas/ImageElement';
import { TextElement as TextComponent } from './canvas/TextElement';
import { EmojiElement as EmojiComponent } from './canvas/EmojiElement';
import { StickerComponent } from './canvas/StickerElement';
import { MobileToolbar } from './toolbar/MobileToolbar';
import { MobileFiltersPanel } from './panels/MobileFiltersPanel';
import { GridSelector } from './controls/GridSelector';
import { GridLineSettings } from './controls/GridLineSettings';
import { GridOverlay } from './canvas/GridOverlay';
import { GridModeLayer } from './canvas/GridModeLayer';
import { NewCompositionModal } from './modals/NewCompositionModal';
import { TextEditorModal } from './modals/TextEditorModal';
import { ExportProgressModal } from './modals/ExportProgressModal';
import { StickerPicker } from './modals/StickerPicker';
import { UpdateBanner } from './UpdateBanner';
import { WhatsNewWindow } from './WhatsNewWindow';
import type { CanvasElement, ImageElement, TextElement, EmojiElement, StickerElement, TempCropData } from '../types/canvas';
import { canvasPresets } from '../types/canvas';
import { COLORS } from '../data/colors';
import { useGrid } from '../hooks/useGrid';
import { useImageHandlers } from '../hooks/useImageHandlers';
import { useElementActions } from '../hooks/useElementActions';
import { useTextEmoji } from '../hooks/useTextEmoji';
import { useStickers } from '../hooks/useStickers';
import { useExport } from '../hooks/useExport';

const DEFAULT_BACKGROUND = '#FFFFFF';

const PixCollage = () => {
  const { t, i18n } = useTranslation();

  const [elements, setElements] = useState<CanvasElement[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 1080, height: 1080 }); // Carré par défaut
  const [selectedPreset, setSelectedPreset] = useState('square');
  const [showCanvasSizeMenu, setShowCanvasSizeMenu] = useState(false);
  // One colour behind the whole collage; null draws none (transparent image)
  const [backgroundColor, setBackgroundColor] = useState<string | null>(DEFAULT_BACKGROUND);
  const [isCropping, setIsCropping] = useState(false);
  const [snapRotation] = useState(true); // Snap rotation always enabled
  const [tempCropData, setTempCropData] = useState<TempCropData | null>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [toast, setToast] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [showLangMenu, setShowLangMenu] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showStickerPicker, setShowStickerPicker] = useState(false);
  const [editingTextElement, setEditingTextElement] = useState<TextElement | null>(null);
  const [showGridSelector, setShowGridSelector] = useState(false);
  const [showNewComposition, setShowNewComposition] = useState(true); // Show at startup
  // No Cancel at startup: there is no collage to go back to
  const [canCancelNewComposition, setCanCancelNewComposition] = useState(false);
  const [showLineSettings, setShowLineSettings] = useState(false);
  
  // Orientation basée sur les dimensions de la fenêtre (plus de distinction desktop/mobile)
  const [isLandscape, setIsLandscape] = useState(false);
  const [mobileToolbarCollapsed, setMobileToolbarCollapsed] = useState(false);
  
  // Zoom du canvas pour vue d'ensemble
  const [canvasZoom, setCanvasZoom] = useState(1); // 1 = 100%, 0.5 = 50%, etc.
  
  // État temporaire pour affichage instantané des filtres
  const [tempFilters, setTempFilters] = useState<NonNullable<ImageElement['filters']> | null>(null);
  const debouncedFilters = useDebounce(tempFilters, 300); // Augmenté pour réduire les re-renders

  const selectedElement = elements.find(el => el.id === selectedId);
  const selectedImage = selectedElement?.type === 'image' ? selectedElement : null;

  // Grid system integration
  const grid = useGrid({ canvasSize, elements, setElements, setSelectedId });
  
  // Image handlers
  const { onDrop: onDropHandler } = useImageHandlers({
    elements,
    canvasSize,
    setElements,
    setSelectedId,
    setToast,
    scrollRef,
    gridMode: grid.gridMode,
    canvasZoom,
  });
  
  // Element actions (delete, z-order, crop)
  const elementActions = useElementActions({
    elements,
    setElements,
    selectedId,
    setSelectedId,
    setIsCropping,
    tempCropData,
    setTempCropData,
    setToast,
  });
  
  // Text and Emoji handlers
  const textEmoji = useTextEmoji({
    elements,
    setElements,
    setSelectedId,
    canvasSize,
  });
  
  // Sticker handlers
  const stickers = useStickers({
    elements,
    setElements,
    canvasSize,
  });
  
  // Override handleTextDoubleClick to use new modal
  const handleTextDoubleClick = (id: string) => {
    const text = elements.find(el => el.id === id && el.type === 'text') as TextElement | undefined;
    if (text) setEditingTextElement(text);
  };

  // Add text and open its editor on the very element just created
  const addTextWithEditor = () => {
    setEditingTextElement(textEmoji.addText());
  };

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(t);
  }, [toast]);


  // Auto close filters when no selection or when cropping
  useEffect(() => {
    if (!selectedId || isCropping) setShowFilters(false);
  }, [selectedId, isCropping]);

  // The filters panel renders only with a selected image, out of cropping,
  // and once its values are known (MobileFiltersPanel returns null without).
  const filtersPanelShown = showFilters && selectedId !== null && !isCropping && tempFilters !== null;

  // Sync tempFilters when selected image changes (intentionally only tracking id)
  useEffect(() => {
    if (selectedImage?.filters) {
      setTempFilters(selectedImage.filters);
    } else if (selectedImage) {
      setTempFilters({
        brightness: 100,
        contrast: 100,
        saturation: 100,
        blur: 0,
        grayscale: false,
        sepia: false,
      });
    } else {
      setTempFilters(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedImage?.id]);

  // Appliquer les filtres débounced (optimisation performance)
  useEffect(() => {
    if (!debouncedFilters || !selectedId) return;
    
    setElements(prev => prev.map(el => {
      if (el.id === selectedId && el.type === 'image') {
        return { ...el, filters: debouncedFilters };
      }
      return el;
    }));
  }, [debouncedFilters, selectedId]);

  // Détection orientation basée sur dimensions fenêtre (plus de distinction desktop/mobile)
  useEffect(() => {
    const handleResize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      
      // Orientation: paysage si largeur > hauteur, portrait sinon
      const landscape = w > h;
      setIsLandscape(landscape);
      
      // Canvas garde SA TAILLE FIXE choisie par l'utilisateur
      // On ne redimensionne plus automatiquement !
    };
    
    // Appel initial
    handleResize();
    
    // Écouter changements d'orientation pour UI seulement
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, []);

  const onDrop = useCallback(async (acceptedFiles: File[]) => {
    await onDropHandler(acceptedFiles, t('toast.imageAdded', { count: acceptedFiles.length }));
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, [onDropHandler, t]);

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    onDrop,
    accept: {
      'image/*': ['.jpeg', '.jpg', '.png', '.webp', '.gif']
    },
    multiple: true,
    noClick: true,
  });

  // Using elementActions.handleDelete and elementActions.handleClear from hook

  const zoomIn = useCallback(() => {
    setCanvasZoom(prev => Math.min(prev + 0.1, 2)); // Max 200%
  }, []);

  const zoomOut = useCallback(() => {
    setCanvasZoom(prev => Math.max(prev - 0.1, 0.2)); // Min 20%
  }, []);

  const zoomReset = useCallback(() => {
    setCanvasZoom(1);
  }, []);

  // Memoized toggle handlers
  const toggleToolbar = useCallback(() => {
    setMobileToolbarCollapsed(prev => !prev);
  }, []);

  const toggleFilters = useCallback(() => {
    setShowFilters(prev => !prev);
  }, []);

  const closeLineSettings = useCallback(() => {
    setShowLineSettings(false);
  }, []);

  // In crop mode a tap elsewhere changes nothing: the crop stays on its
  // photo until "Apply" or "Cancel" (issue #99).
  const selectUnlessCropping = useCallback((id: string | null) => {
    if (!isCropping) setSelectedId(id);
  }, [isCropping]);

  // Memoized Stage click handler
  const handleStageClick = useCallback((e: { target: { getStage: () => unknown } }) => {
    const clickedOnEmpty = e.target === e.target.getStage();
    if (clickedOnEmpty) {
      selectUnlessCropping(null);
    }
  }, [selectUnlessCropping]);
  
  // Two-finger pan gesture for scrolling the container
  const lastTouchCenter = useRef<{ x: number; y: number } | null>(null);
  
  useEffect(() => {
    const scrollContainer = scrollRef.current;
    if (!scrollContainer) return;
    
    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        const touch1 = e.touches[0];
        const touch2 = e.touches[1];
        
        // Two fingers - pan the scroll container
        const centerX = (touch1.clientX + touch2.clientX) / 2;
        const centerY = (touch1.clientY + touch2.clientY) / 2;
        
        if (lastTouchCenter.current) {
          const dx = lastTouchCenter.current.x - centerX;
          const dy = lastTouchCenter.current.y - centerY;
          scrollContainer.scrollLeft += dx;
          scrollContainer.scrollTop += dy;
        }
        
        lastTouchCenter.current = { x: centerX, y: centerY };
        e.preventDefault();
      }
    };
    
    const handleTouchEnd = () => {
      lastTouchCenter.current = null;
    };
    
    scrollContainer.addEventListener('touchmove', handleTouchMove, { passive: false });
    scrollContainer.addEventListener('touchend', handleTouchEnd);
    
    return () => {
      scrollContainer.removeEventListener('touchmove', handleTouchMove);
      scrollContainer.removeEventListener('touchend', handleTouchEnd);
    };
  }, []);

  const toolbarRef = useRef<HTMLDivElement>(null);

  // The width the fit may use: the work area's, less what the toolbar open at
  // the side covers of it (it is fixed over the page's right edge)
  const sideToolbarRoom = useCallback((area: HTMLElement) => {
    const width = area.clientWidth;
    const toolbar = toolbarRef.current;
    if (!isLandscape || mobileToolbarCollapsed || !toolbar) return width;
    const toolbarLeft = toolbar.getBoundingClientRect().left;
    const areaLeft = area.getBoundingClientRect().left + area.clientLeft;
    const room = Math.floor(toolbarLeft - areaLeft);
    // A toolbar not to the right of the area's left edge covers none of it
    return room > 0 && room < width ? room : width;
  }, [isLandscape, mobileToolbarCollapsed]);

  const zoomToFit = useCallback(() => {
    if (!scrollRef.current) return;
    const container = scrollRef.current;
    const containerWidth = sideToolbarRoom(container) - 40; // Padding
    const containerHeight = container.clientHeight - 80; // Padding + indicator
    
    const scaleX = containerWidth / canvasSize.width;
    const scaleY = containerHeight / canvasSize.height;
    // Never above 100%, never under 20% (the floor of "Zoom-"): under it the
    // canvas is shown from its top-left and the rest reached by scrolling
    const scale = Math.max(Math.min(scaleX, scaleY, 1), 0.2);
    
    setCanvasZoom(scale);
    // A fitted canvas is shown from its top-left
    container.scrollTop = 0;
    container.scrollLeft = 0;
  }, [canvasSize, sideToolbarRoom]);

  // The toolbar held upright and open covers the bottom of the screen: the
  // work area ends at its top edge (null: no such limit, the area as before)
  const [toolbarRoom, setToolbarRoom] = useState<number | null>(null);
  const toolbarShown = !(filtersPanelShown && !isLandscape);
  const measureToolbarRoom = useCallback(() => {
    if (isLandscape || mobileToolbarCollapsed) {
      setToolbarRoom(null);
      return;
    }
    const toolbar = toolbarRef.current;
    const area = scrollRef.current;
    // Toolbar given way to the filters panel: keep the area as it was
    if (!toolbar || !area) return;
    // Page coordinates: the toolbar is fixed, the area moves with the page
    const toolbarTop = toolbar.getBoundingClientRect().top + window.scrollY;
    const areaTop = area.getBoundingClientRect().top + window.scrollY;
    const room = Math.max(Math.floor(toolbarTop - areaTop), 100);
    setToolbarRoom(prev => (prev === room ? prev : room));
  }, [isLandscape, mobileToolbarCollapsed]);

  useLayoutEffect(() => {
    measureToolbarRoom();
  }, [measureToolbarRoom, toolbarShown, isCropping, grid.gridMode, canvasSize]);

  useEffect(() => {
    window.addEventListener('resize', measureToolbarRoom);
    return () => window.removeEventListener('resize', measureToolbarRoom);
  }, [measureToolbarRoom]);

  // The room the page leaves the work area for it not to scroll as a whole:
  // the window's height less what is above the area and below it (the
  // header, the paddings, the line under the card). That is the same
  // whatever the area's height, so it settles at once; measured again when
  // the line under the card comes, goes or changes, and on a resize.
  const pageRef = useRef<HTMLDivElement>(null);
  const pageContentRef = useRef<HTMLDivElement>(null);
  const [pageRoom, setPageRoom] = useState<number | null>(null);
  const pageRoomRef = useRef<number | null>(null);
  // The page's bottom padding (room for the toolbar on a narrow screen)
  // changes only with the window's width: read on mount and on a resize
  const pagePadding = useRef(0);
  const readPagePadding = useCallback(() => {
    if (!pageRef.current) return;
    pagePadding.current = parseFloat(getComputedStyle(pageRef.current).paddingBottom) || 0;
  }, []);
  const measurePageRoom = useCallback(() => {
    const content = pageContentRef.current;
    const area = scrollRef.current;
    if (!content || !area) return;
    const areaBox = area.getBoundingClientRect();
    const above = areaBox.top + window.scrollY;
    const below = content.getBoundingClientRect().bottom - areaBox.bottom + pagePadding.current;
    const room = Math.floor(window.innerHeight - Math.max(above, 0) - Math.max(below, 0));
    // No update at all when unchanged: not even a render that bails out
    if (room === pageRoomRef.current) return;
    pageRoomRef.current = room;
    setPageRoom(room);
  }, []);
  useLayoutEffect(() => {
    readPagePadding();
  }, [readPagePadding]);
  const summaryShown = elements.length > 0 || grid.gridMode === 'grid';
  useLayoutEffect(() => {
    measurePageRoom();
  }, [measurePageRoom, summaryShown, selectedId, t]);
  useEffect(() => {
    const onResize = () => {
      readPagePadding();
      measurePageRoom();
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [readPagePadding, measurePageRoom]);

  // The toolbar's own box can change without any state of ours: its bottom
  // offset (the safe area, set after the first render) or its rows. A stable
  // callback, for the memoised toolbar not to render again for it.
  const measureToolbarRoomRef = useRef(measureToolbarRoom);
  useLayoutEffect(() => {
    measureToolbarRoomRef.current = measureToolbarRoom;
  }, [measureToolbarRoom]);
  const onToolbarPlacementChange = useCallback(() => measureToolbarRoomRef.current(), []);
  useEffect(() => {
    const toolbar = toolbarRef.current;
    if (!toolbar || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => measureToolbarRoomRef.current());
    observer.observe(toolbar);
    return () => observer.disconnect();
  }, [toolbarShown, mobileToolbarCollapsed]);

  // A fit is asked, then done once the work area has its new size
  const [fitRequest, setFitRequest] = useState(0);
  const requestFit = useCallback(() => setFitRequest(n => n + 1), []);
  const zoomToFitRef = useRef(zoomToFit);
  useEffect(() => {
    zoomToFitRef.current = zoomToFit;
  }, [zoomToFit]);
  useEffect(() => {
    if (fitRequest === 0) return;
    // Small delay to ensure layout is ready
    const id = setTimeout(() => zoomToFitRef.current(), 100);
    return () => clearTimeout(id);
  }, [fitRequest]);

  // Auto-zoom to fit when entering grid mode or changing grid template
  useEffect(() => {
    if (grid.gridMode === 'grid' && grid.gridZones.length > 0) {
      requestFit();
    }
  }, [grid.gridMode, grid.gridZones.length, requestFit]);

  // Fit again when the canvas size changes
  const lastCanvasSize = useRef(canvasSize);
  useEffect(() => {
    if (lastCanvasSize.current === canvasSize) return;
    lastCanvasSize.current = canvasSize;
    requestFit();
  }, [canvasSize, requestFit]);

  // Fit when the first element is put on an empty canvas in free mode
  const lastElementCount = useRef(elements.length);
  useEffect(() => {
    const before = lastElementCount.current;
    lastElementCount.current = elements.length;
    if (grid.gridMode === 'free' && before === 0 && elements.length > 0) {
      requestFit();
    }
  }, [elements.length, grid.gridMode, requestFit]);

  // Export hook
  const { isExporting, exportProgress, handleExport } = useExport({
    stageRef,
    canvasSize,
    gridMode: grid.gridMode,
    selectedId,
    setSelectedId,
    setToast,
    t,
  });

  const handleTransform = useCallback((id: string, newAttrs: Partial<CanvasElement>) => {
    setElements(prevElements => prevElements.map(el => 
      el.id === id ? { ...el, ...newAttrs } as CanvasElement : el
    ));
  }, [setElements]);

  // Using elementActions.bringToFront, elementActions.sendToBack,
  // elementActions.bringForward, elementActions.sendBackward from hook

  // Mise à jour temporaire des filtres (affichage instantané, pas de re-render canvas)
  const updateTempFilter = useCallback((filterId: keyof NonNullable<ImageElement['filters']>, value: number | boolean) => {
    setTempFilters(prev => {
      if (!prev) return null;
      return { ...prev, [filterId]: value };
    });
  }, []);

  const resetFilters = () => {
    if (!selectedId) return;
    // Réinitialiser les filtres temporaires immédiatement
    setTempFilters({
      brightness: 100,
      contrast: 100,
      saturation: 100,
      blur: 0,
      grayscale: false,
      sepia: false
    });
  };

  // Crop functions moved to elementActions hook

  // Empty the collage: done only once a new start is chosen in the window
  const resetCollage = () => {
    elementActions.handleClear(); // Clear all elements
    grid.clearGrid(); // Clear grid zones
    setCanvasZoom(1); // Reset zoom
    setBackgroundColor(DEFAULT_BACKGROUND); // A new collage starts white
    // The canvas area is kept between two collages: the new one starts
    // at its top left, not at the old one's scroll
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
      scrollRef.current.scrollLeft = 0;
    }
  };

  // Handle new composition choices
  const handleStartFreeMode = () => {
    resetCollage();
    grid.setGridMode('free');
    setShowNewComposition(false);
  };

  const handleStartGridMode = (gridId: string) => {
    resetCollage();
    // A new start begins with empty cells: no photo of the old collage
    grid.startGrid(gridId);
    
    // Auto-adapt canvas format based on orientation
    if (isLandscape) {
      // Landscape orientation - prefer 16:9 format
      setCanvasSize({ width: 1920, height: 1080 });
      setSelectedPreset('landscape');
    } else {
      // Portrait orientation - prefer 9:16 format  
      setCanvasSize({ width: 1080, height: 1920 });
      setSelectedPreset('ig-story');
    }
    setShowNewComposition(false);
  };
  
  // New composition - only opens the window; Cancel there keeps the collage
  const handleNewComposition = () => {
    setCanCancelNewComposition(true);
    setShowNewComposition(true);
  };

  // Handle adding image to a specific grid zone
  const handleAddToZone = useCallback((zoneId: string) => {
    const zone = grid.gridZones.find(z => z.id === zoneId);
    if (!zone) return;

    // Calculate zone absolute dimensions
    const zoneAbsX = zone.x * canvasSize.width;
    const zoneAbsY = zone.y * canvasSize.height;
    const zoneAbsWidth = zone.width * canvasSize.width;
    const zoneAbsHeight = zone.height * canvasSize.height;

    // Open file picker
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      
      // Load image to get dimensions
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new window.Image();
        const url = URL.createObjectURL(file);
        image.onload = () => {
          URL.revokeObjectURL(url);
          resolve(image);
        };
        image.onerror = reject;
        image.src = url;
      });

      // Calculate scale to fill zone (cover mode)
      const scaleX = zoneAbsWidth / img.width;
      const scaleY = zoneAbsHeight / img.height;
      const scale = Math.max(scaleX, scaleY); // Cover mode - image may overflow

      const baseZ = elements.length > 0 ? Math.max(...elements.map(el => el.zIndex)) : 0;

      const newImage: ImageElement = {
        type: 'image',
        id: Math.random().toString(36).substr(2, 9),
        image: img,
        x: zoneAbsX + (zoneAbsWidth - img.width * scale) / 2, // Center in zone
        y: zoneAbsY + (zoneAbsHeight - img.height * scale) / 2,
        width: img.width,
        height: img.height,
        rotation: 0,
        scaleX: scale,
        scaleY: scale,
        zIndex: baseZ + 1,
      };

      setElements(prev => [...prev, newImage]);
      setSelectedId(newImage.id);
      grid.assignElementToZone(zoneId, newImage.id);
    };
    input.click();
  }, [grid, canvasSize, elements, setElements, setSelectedId]);

  // Memoize sorted elements to avoid recalculation on every render
  const sortedElements = useMemo(() => 
    [...elements].sort((a, b) => a.zIndex - b.zIndex), 
    [elements]
  );
  
  const sortedImages = useMemo(() => 
    sortedElements.filter((el): el is ImageElement => el.type === 'image'),
    [sortedElements]
  );
  
  const sortedTexts = useMemo(() => 
    sortedElements.filter((el): el is TextElement => el.type === 'text'),
    [sortedElements]
  );
  
  const sortedEmojis = useMemo(() => 
    sortedElements.filter((el): el is EmojiElement => el.type === 'emoji'),
    [sortedElements]
  );
  
  const sortedStickers = useMemo(() => 
    sortedElements.filter((el): el is StickerElement => el.type === 'sticker'),
    [sortedElements]
  );

  return (
    <div ref={pageRef} className="min-h-screen bg-gradient-to-br from-indigo-50 via-white to-purple-50 pb-24 md:pb-0">
      <div ref={pageContentRef} className="container mx-auto p-3 sm:p-6 max-w-7xl">
        {/* Header */}
        <div className="text-center mb-4 sm:mb-8">
          <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold bg-gradient-to-r from-indigo-600 to-purple-600 bg-clip-text text-transparent mb-2">
            {t('app.title')}
          </h1>
          <p className="text-sm sm:text-base text-gray-600">{t('app.subtitle')}</p>
        </div>
        
        {/* Canvas Area - Always full width (no sidebar) */}
        <div>
          <div>
            <div
              {...getRootProps()}
              className={`bg-white/80 backdrop-blur-sm rounded-xl sm:rounded-2xl shadow-xl p-3 sm:p-6 transition-all duration-300 border-2 ${
                isDragActive 
                  ? 'border-indigo-400 bg-indigo-50/50 scale-[0.99]' 
                  : 'border-transparent hover:shadow-2xl'
              }`}
            >
              <input {...getInputProps()} />
              <div 
                className="bg-gradient-to-br from-gray-50 to-gray-100 rounded-xl overflow-auto border border-gray-200 shadow-inner" 
                style={{ 
                  height: Math.min(
                    // The fit's margins, 80 px for the padding and the label,
                    // where the page has room for them; never less than the
                    // canvas and 40 px, the area as it was before
                    Math.min(
                      canvasSize.height + 80,
                      Math.max(canvasSize.height + 40, pageRoom ?? Infinity),
                    ),
                    window.innerHeight - 200,
                    toolbarRoom ?? Infinity,
                  ),
                  backgroundImage: 'radial-gradient(circle, #e5e7eb 1px, transparent 1px)',
                  backgroundSize: '20px 20px',
                  touchAction: 'pan-x pan-y',
                  WebkitUserSelect: 'none',
                  userSelect: 'none',
                  overscrollBehavior: 'contain'
                }}
                ref={scrollRef}
              >
                {elements.length === 0 && grid.gridMode === 'free' ? (
                  <div className="text-center text-gray-400 max-w-md">
                    <PhotoIcon className="h-20 w-20 mx-auto mb-4 text-gray-300" />
                    <p className="text-lg font-medium text-gray-500 mb-2">{t('canvas.startCollage')}</p>
                    <p className="text-sm text-gray-400">
                      {t('canvas.dragImages')}
                    </p>
                  </div>
                ) : (
                  <div 
                    style={{
                      boxShadow: '0 4px 12px rgba(0, 0, 0, 0.1)',
                      borderRadius: '4px',
                      position: 'relative',
                      transform: `scale(${canvasZoom})`,
                      transformOrigin: 'top left',
                      margin: canvasZoom < 1 ? '20px' : '0'
                    }}
                  >
                    {/* Canvas size indicator */}
                    <div className="absolute -top-8 left-0 text-xs font-medium text-indigo-600 bg-white/90 px-2 py-1 rounded-md shadow-sm">
                      {canvasSize.width} × {canvasSize.height} px • {Math.round(canvasZoom * 100)}%
                    </div>
                    <Stage
                      width={canvasSize.width}
                      height={canvasSize.height}
                      ref={stageRef}
                      onClick={handleStageClick}
                    >
                      {/* Background: under everything, takes no touch, not an element */}
                      {backgroundColor && (
                        <Layer listening={false}>
                          <Rect
                            x={0}
                            y={0}
                            width={canvasSize.width}
                            height={canvasSize.height}
                            fill={backgroundColor}
                            listening={false}
                          />
                        </Layer>
                      )}
                      {grid.gridMode === 'grid' ? (
                        <>
                          {/* Images clipped in zones */}
                          <GridModeLayer
                            zones={grid.gridZones}
                            elements={elements}
                            canvasWidth={canvasSize.width}
                            canvasHeight={canvasSize.height}
                            selectedId={selectedId}
                            onSelectElement={setSelectedId}
                            onTransform={handleTransform}
                            onAddToZone={handleAddToZone}
                            lineColor={grid.gridLineColor}
                            lineWidth={grid.gridLineWidth}
                            lineStyle={grid.gridLineStyle}
                          />
                          {/* Texts and emojis NOT clipped - drawn on entire grid */}
                          <Layer>
                            {sortedTexts.map((txt) => (
                              <TextComponent
                                key={txt.id}
                                textData={txt}
                                isSelected={txt.id === selectedId}
                                onSelect={() => setSelectedId(txt.id)}
                                onTransform={handleTransform}
                                onDoubleClick={handleTextDoubleClick}
                              />
                            ))}
                            {sortedEmojis.map((emoji) => (
                              <EmojiComponent
                                key={emoji.id}
                                emojiData={emoji}
                                isSelected={emoji.id === selectedId}
                                onSelect={() => setSelectedId(emoji.id)}
                                onTransform={handleTransform}
                              />
                            ))}
                            {sortedStickers.map((sticker) => (
                              <StickerComponent
                                key={sticker.id}
                                sticker={sticker}
                                isSelected={sticker.id === selectedId}
                                onSelect={() => setSelectedId(sticker.id)}
                                onTransform={handleTransform}
                                snapRotation={snapRotation}
                              />
                            ))}
                          </Layer>
                        </>
                      ) : (
                        <Layer>
                          {sortedImages.map((img) => (
                            <ImageComponent
                              key={img.id}
                              imageData={img}
                              isSelected={img.id === selectedId}
                              onSelect={() => selectUnlessCropping(img.id)}
                              onTransform={handleTransform}
                              snapRotation={snapRotation}
                              isCropping={isCropping && img.id === selectedId}
                              tempCropData={img.id === selectedId ? tempCropData : null}
                              onCropChange={setTempCropData}
                            />
                          ))}
                          {sortedTexts.map((txt) => (
                            <TextComponent
                              key={txt.id}
                              textData={txt}
                              isSelected={txt.id === selectedId}
                              onSelect={() => selectUnlessCropping(txt.id)}
                              onTransform={handleTransform}
                              onDoubleClick={handleTextDoubleClick}
                            />
                          ))}
                          {sortedEmojis.map((emoji) => (
                            <EmojiComponent
                              key={emoji.id}
                              emojiData={emoji}
                              isSelected={emoji.id === selectedId}
                              onSelect={() => selectUnlessCropping(emoji.id)}
                              onTransform={handleTransform}
                            />
                          ))}
                          {sortedStickers.map((sticker) => (
                            <StickerComponent
                              key={sticker.id}
                              sticker={sticker}
                              isSelected={sticker.id === selectedId}
                              onSelect={() => selectUnlessCropping(sticker.id)}
                              onTransform={handleTransform}
                              snapRotation={snapRotation}
                            />
                          ))}
                        </Layer>
                      )}
                      
                      {/* Grid overlay */}
                      <GridOverlay
                        zones={grid.gridZones}
                        canvasWidth={canvasSize.width}
                        canvasHeight={canvasSize.height}
                        visible={grid.showGridOverlay}
                        lineColor={grid.gridLineColor}
                        lineWidth={grid.gridLineWidth}
                        lineStyle={grid.gridLineStyle}
                      />
                    </Stage>
                  </div>
                )}
              </div>
            </div>
            {(elements.length > 0 || grid.gridMode === 'grid') && (
              <div className="mt-4 text-center text-sm text-gray-500">
                {grid.gridMode === 'grid' 
                  ? `${grid.gridZones.length} ${t('grid.zones')} • ${canvasSize.width}×${canvasSize.height}px`
                  : `${t('canvas.imageCount', { count: elements.length })} • ${canvasSize.width}×${canvasSize.height}px`
                }
                {selectedId && ` • ${t('canvas.imageSelected')}`}
              </div>
            )}
          </div>
        </div>
      </div>
      
      {/* Toolbar (adapts to portrait/landscape). Upright, it gives its place to
          the filters panel while that is shown: drawn over each other, the
          panel's controls could not be touched. */}
      {toolbarShown && (
        <MobileToolbar
          panelRef={toolbarRef}
          onPlacementChange={onToolbarPlacementChange}
          isCollapsed={mobileToolbarCollapsed}
          onToggleCollapse={toggleToolbar}
          isLandscape={isLandscape}
          isCropping={isCropping}
          selectedId={selectedId}
          selectedElementType={selectedElement?.type || null}
          selectedImageExists={!!selectedImage}
          hasElements={elements.length > 0}
          onAddImages={() => (open ? open() : fileInputRef.current?.click())}
          onEditText={() => selectedElement?.type === 'text' && handleTextDoubleClick(selectedElement.id)}
          onCrop={elementActions.startCrop}
          onToggleFilters={toggleFilters}
          onAddText={addTextWithEditor}
          onAddEmoji={() => setShowEmojiPicker(true)}
          onShowStickerPicker={() => setShowStickerPicker(true)}
          onShowGridSelector={() => setShowGridSelector(true)}
          gridMode={grid.gridMode}
          onExport={handleExport}
          onShowLineSettings={() => setShowLineSettings(true)}
          onShowCanvasSizeMenu={() => setShowCanvasSizeMenu(true)}
          canvasSize={canvasSize}
          canvasZoom={canvasZoom}
          onZoomIn={zoomIn}
          onZoomOut={zoomOut}
          onZoomReset={zoomReset}
          onNewComposition={handleNewComposition}
          onBringForward={elementActions.bringForward}
          onSendBackward={elementActions.sendBackward}
          onDelete={elementActions.handleDelete}
          onApplyCrop={elementActions.applyCrop}
          onCancelCrop={elementActions.cancelCrop}
        />
      )}
      
      {/* Filters panel */}
      <MobileFiltersPanel
        show={filtersPanelShown}
        isLandscape={isLandscape}
        filters={tempFilters}
        onFilterChange={updateTempFilter}
        onReset={resetFilters}
        onClose={() => setShowFilters(false)}
      />
      {/* Canvas size selector modal */}
      {showCanvasSizeMenu && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setShowCanvasSizeMenu(false)}>
          {/* Bounded by the screen (less the overlay's padding) and scrolled inside,
              so every size, colour and "None" can be reached on a small phone */}
          <div className="bg-white rounded-xl shadow-2xl max-w-sm w-full max-h-full flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="p-6 pb-3 min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <h4 className="font-semibold text-gray-800 mb-4 text-lg">
              {t('canvas.size')}
            </h4>
            <div className="space-y-2">
              {canvasPresets.map(preset => (
                <button
                  key={preset.id}
                  onClick={() => {
                    setCanvasSize({ width: preset.width, height: preset.height });
                    setSelectedPreset(preset.id);
                    setShowCanvasSizeMenu(false);
                  }}
                  className={`w-full px-4 py-3 text-left text-sm rounded-lg transition-colors ${
                    selectedPreset === preset.id 
                      ? 'bg-indigo-600 text-white font-medium' 
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                >
                  {preset.name} <span className="text-xs opacity-75">({preset.width}×{preset.height})</span>
                </button>
              ))}
            </div>
            <p className="font-semibold text-gray-800 mt-6 mb-3">
              {t('canvas.background')}
            </p>
            <div className="grid grid-cols-5 gap-2">
              {COLORS.map((color) => (
                <button
                  key={color}
                  onClick={() => setBackgroundColor(color)}
                  className={`w-full h-10 rounded-lg border-2 transition-transform hover:scale-110 ${
                    backgroundColor === color ? 'border-indigo-600 ring-2 ring-indigo-300' : 'border-gray-300'
                  }`}
                  style={{ backgroundColor: color }}
                  title={color}
                  aria-pressed={backgroundColor === color}
                />
              ))}
            </div>
            <button
              onClick={() => setBackgroundColor(null)}
              className={`w-full mt-2 px-4 py-3 text-left text-sm rounded-lg transition-colors ${
                backgroundColor === null
                  ? 'bg-indigo-600 text-white font-medium'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
              aria-pressed={backgroundColor === null}
            >
              {t('canvas.backgroundNone')}
            </button>
            </div>
            {/* Outside the scrolled part, so it is always seen without scrolling:
                a colour or "None" leaves the menu open, this closes it */}
            <div className="px-6 pb-4 pt-2 shrink-0 border-t border-gray-100">
              <button
                onClick={() => setShowCanvasSizeMenu(false)}
                className="w-full px-4 py-2 bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300 font-medium"
              >
                {t('mobile.close')}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Language selector */}
      <div className="fixed top-16 right-4 z-50">
        <button
          onClick={() => setShowLangMenu(!showLangMenu)}
          className="p-2 bg-white/95 backdrop-blur shadow-lg rounded-full border border-gray-200 hover:bg-gray-50 transition-colors"
          title={t('mobile.language')}
        >
          <LanguageIcon className="h-5 w-5 text-gray-700" />
        </button>
        {showLangMenu && (
          <div className="absolute top-12 right-0 bg-white shadow-xl rounded-lg border border-gray-200 overflow-hidden min-w-[140px]">
            <button
              onClick={() => { i18n.changeLanguage('en'); setShowLangMenu(false); }}
              className={`w-full px-4 py-2 text-left text-sm hover:bg-gray-50 transition-colors ${i18n.language === 'en' ? 'bg-indigo-50 text-indigo-700 font-medium' : 'text-gray-700'}`}
            >
              {t('languages.en')}
            </button>
            <button
              onClick={() => { i18n.changeLanguage('fr'); setShowLangMenu(false); }}
              className={`w-full px-4 py-2 text-left text-sm hover:bg-gray-50 transition-colors ${i18n.language === 'fr' ? 'bg-indigo-50 text-indigo-700 font-medium' : 'text-gray-700'}`}
            >
              {t('languages.fr')}
            </button>
          </div>
        )}
      </div>

      {/* Grid Line Settings Modal */}
      {showLineSettings && grid.gridMode === 'grid' && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={closeLineSettings}>
          <div className="bg-white rounded-xl shadow-2xl p-6 max-w-sm w-full" onClick={(e) => e.stopPropagation()}>
            <GridLineSettings
              lineColor={grid.gridLineColor}
              lineWidth={grid.gridLineWidth}
              lineStyle={grid.gridLineStyle}
              onColorChange={grid.setGridLineColor}
              onWidthChange={grid.setGridLineWidth}
              onStyleChange={grid.setGridLineStyle}
              onClose={closeLineSettings}
            />
          </div>
        </div>
      )}

      {/* Text Editor Modal */}
      <TextEditorModal
        show={!!editingTextElement}
        textElement={editingTextElement}
        onSave={(id, updates) => {
          setElements(prev => prev.map(el => 
            el.id === id && el.type === 'text' ? { ...el, ...updates } as TextElement : el
          ));
          setEditingTextElement(null);
        }}
        onCancel={() => setEditingTextElement(null)}
      />

      {/* Export Progress Modal */}
      <ExportProgressModal
        show={isExporting}
        progress={exportProgress}
      />

      {/* New version of the Android app: a small banner at the top */}
      <UpdateBanner isLandscape={isLandscape} />

      {/* After an update of the Android app: what is new, once */}
      <WhatsNewWindow />

      {/* Toast: a short message (images added, export result), above the export window */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-x-0 z-[300] flex justify-center px-4 pointer-events-none"
          style={{ top: 'max(1rem, env(safe-area-inset-top))' }}
        >
          <div className="max-w-full w-fit px-3 py-1.5 rounded bg-black/80 text-white text-xs shadow break-words">
            {toast}
          </div>
        </div>
      )}

      {/* Emoji picker */}
      {showEmojiPicker && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4" onClick={() => setShowEmojiPicker(false)}>
          <div className="bg-white rounded-xl p-4 shadow-2xl max-w-lg w-full max-h-[80vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-semibold text-gray-800 mb-3 sticky top-0 bg-white">{t('canvas.selectEmoji') || 'Select Emoji'}</h3>
            <div className="grid grid-cols-8 gap-1">
              {[
                // Smileys & People
                '😀','😃','😄','😁','😆','😅','🤣','😂','🙂','🙃','😉','😊','😇','🥰','😍','🤩','😘','😗','😚','😙','🥲','😋','😛','😜','🤪','😝','🤑','🤗','🤭','🤫','🤔','🤐','🤨','😐','😑','😶','😏','😒','🙄','😬','🤥','😌','😔','😪','🤤','😴','😷','🤒','🤕','🤢','🤮','🤧','🥵','🥶','😵','🤯','🤠','🥳','🥸','😎','🤓','🧐','😕','😟','🙁','☹️','😮','😯','😲','😳','🥺','😦','😧','😨','😰','😥','😢','😭','😱','😖','😣','😞','😓','😩','😫','🥱','😤','😡','😠','🤬','😈','👿','💀','☠️','💩','🤡','👹','👺','👻','👽','👾','🤖','😺','😸','😹','😻','😼','😽','🙀','😿','😾',
                // Gestures & Body
                '👋','🤚','🖐','✋','🖖','👌','🤌','🤏','✌️','🤞','🤟','🤘','🤙','👈','👉','👆','🖕','👇','☝️','👍','👎','✊','👊','🤛','🤜','👏','🙌','👐','🤲','🤝','🙏','✍️','💅','🤳','💪','🦾','🦿','🦵','🦶','👂','🦻','👃','🧠','🫀','🫁','🦷','🦴','👀','👁','👅','👄','💋',
                // Hearts & Love
                '💘','💝','💖','💗','💓','💞','💕','💟','❣️','💔','❤️','🧡','💛','💚','💙','💜','🤎','🖤','🤍','💯','💢','💥','💫','💦','💨',
                // Animals & Nature
                '🐶','🐱','🐭','🐹','🐰','🦊','🐻','🐼','🐨','🐯','🦁','🐮','🐷','🐸','🐵','🙈','🙉','🙊','🐔','🐧','🐦','🐤','🐣','🦆','🦅','🦉','🦇','🐺','🐗','🐴','🦄','🐝','🪱','🐛','🦋','🐌','🐞','🐜','🪰','🪲','🦟','🦗','🪳','🕷','🕸','🦂','🐢','🐍','🦎','🦖','🦕','🐙','🦑','🦐','🦞','🦀','🐡','🐠','🐟','🐬','🐳','🐋','🦈','🐊','🐅','🐆','🦓','🦍','🦧','🦣','🐘','🦛','🦏','🐪','🐫','🦒','🦘','🦬','🐃','🐂','🐄','🐎','🐖','🐏','🐑','🦙','🐐','🦌','🐕','🐩','🦮','🐕‍🦺','🐈','🐈‍⬛','🪶','🐓','🦃','🦤','🦚','🦜','🦢','🦩','🕊','🐇','🦝','🦨','🦡','🦫','🦦','🦥','🐁','🐀','🐿','🦔',
                // Food & Drink
                '🍎','🍏','🍊','🍋','🍌','🍉','🍇','🍓','🫐','🍈','🍒','🍑','🥭','🍍','🥥','🥝','🍅','🍆','🥑','🥦','🥬','🥒','🌶','🫑','🌽','🥕','🫒','🧄','🧅','🥔','🍠','🥐','🥯','🍞','🥖','🥨','🧀','🥚','🍳','🧈','🥞','🧇','🥓','🥩','🍗','🍖','🦴','🌭','🍔','🍟','🍕','🫓','🥪','🥙','🧆','🌮','🌯','🫔','🥗','🥘','🫕','🥫','🍝','🍜','🍲','🍛','🍣','🍱','🥟','🦪','🍤','🍙','🍚','🍘','🍥','🥠','🥮','🍢','🍡','🍧','🍨','🍦','🥧','🧁','🍰','🎂','🍮','🍭','🍬','🍫','🍿','🍩','🍪','🌰','🥜','🍯','🥛','🍼','🫖','☕','🍵','🧃','🥤','🧋','🍶','🍺','🍻','🥂','🍷','🥃','🍸','🍹','🧉','🍾','🧊','🥄','🍴','🍽','🥣','🥡','🥢','🧂',
                // Activities & Sports
                '⚽','🏀','🏈','⚾','🥎','🎾','🏐','🏉','🥏','🎱','🪀','🏓','🏸','🏒','🏑','🥍','🏏','🪃','🥅','⛳','🪁','🏹','🎣','🤿','🥊','🥋','🎽','🛹','🛼','🛷','⛸','🥌','🎿','⛷','🏂','🪂','🏋️','🤼','🤸','🤺','🤾','🏌️','🏇','🧘','🏄','🏊','🤽','🚣','🧗','🚵','🚴','🏆','🥇','🥈','🥉','🏅','🎖','🏵','🎗','🎫','🎟','🎪','🤹','🎭','🩰','🎨','🎬','🎤','🎧','🎼','🎹','🥁','🪘','🎷','🎺','🪗','🎸','🪕','🎻','🎲','♟','🎯','🎳','🎮','🎰','🧩',
                // Travel & Places
                '🚗','🚕','🚙','🚌','🚎','🏎','🚓','🚑','🚒','🚐','🛻','🚚','🚛','🚜','🦯','🦽','🦼','🛴','🚲','🛵','🏍','🛺','🚨','🚔','🚍','🚘','🚖','🚡','🚠','🚟','🚃','🚋','🚞','🚝','🚄','🚅','🚈','🚂','🚆','🚇','🚊','🚉','✈️','🛫','🛬','🛩','💺','🛰','🚀','🛸','🚁','🛶','⛵','🚤','🛥','🛳','⛴','🚢','⚓','🪝','⛽','🚧','🚦','🚥','🚏','🗺','🗿','🗽','🗼','🏰','🏯','🏟','🎡','🎢','🎠','⛲','⛱','🏖','🏝','🏜','🌋','⛰','🏔','🗻','🏕','⛺','🛖','🏠','🏡','🏘','🏚','🏗','🏭','🏢','🏬','🏣','🏤','🏥','🏦','🏨','🏪','🏫','🏩','💒','🏛','⛪','🕌','🕍','🛕','🕋','⛩','🛤','🛣','🗾','🎑','🏞','🌅','🌄','🌠','🎇','🎆','🌇','🌆','🏙','🌃','🌌','🌉','🌁',
                // Objects
                '⌚','📱','📲','💻','⌨️','🖥','🖨','🖱','🖲','🕹','🗜','💾','💿','📀','📼','📷','📸','📹','🎥','📽','🎞','📞','☎️','📟','📠','📺','📻','🎙','🎚','🎛','🧭','⏱','⏲','⏰','🕰','⌛','⏳','📡','🔋','🔌','💡','🔦','🕯','🪔','🧯','🛢','💸','💵','💴','💶','💷','🪙','💰','💳','💎','⚖️','🪜','🧰','🪛','🔧','🔨','⚒','🛠','⛏','🪚','🔩','⚙️','🪤','🧱','⛓','🧲','🔫','💣','🧨','🪓','🔪','🗡','⚔️','🛡','🚬','⚰️','🪦','⚱️','🏺','🔮','📿','🧿','💈','⚗️','🔭','🔬','🕳','🩹','🩺','💊','💉','🩸','🧬','🦠','🧫','🧪','🌡','🧹','🪠','🧺','🧻','🚽','🚰','🚿','🛁','🛀','🧼','🪥','🪒','🧽','🪣','🧴','🛎','🔑','🗝','🚪','🪑','🛋','🛏','🛌','🧸','🪆','🖼','🪞','🪟','🛍','🛒','🎁','🎈','🎏','🎀','🪄','🪅','🎊','🎉','🎎','🏮','🎐','🧧','✉️','📩','📨','📧','💌','📥','📤','📦','🏷','🪧','📪','📫','📬','📭','📮','📯','📜','📃','📄','📑','🧾','📊','📈','📉','🗒','🗓','📆','📅','🗑','📇','🗃','🗳','🗄','📋','📁','📂','🗂','🗞','📰','📓','📔','📒','📕','📗','📘','📙','📚','📖','🔖','🧷','🔗','📎','🖇','📐','📏','🧮','📌','📍','✂️','🖊','🖋','✒️','🖌','🖍','📝','✏️','🔍','🔎','🔏','🔐','🔒','🔓',
                // Symbols
                '❤️','🧡','💛','💚','💙','💜','🖤','🤍','🤎','💔','❣️','💕','💞','💓','💗','💖','💘','💝','💟','☮️','✝️','☪️','🕉','☸️','✡️','🔯','🕎','☯️','☦️','🛐','⛎','♈','♉','♊','♋','♌','♍','♎','♏','♐','♑','♒','♓','🆔','⚛️','🉑','☢️','☣️','📴','📳','🈶','🈚','🈸','🈺','🈷️','✴️','🆚','💮','🉐','㊙️','㊗️','🈴','🈵','🈹','🈲','🅰️','🅱️','🆎','🆑','🅾️','🆘','❌','⭕','🛑','⛔','📛','🚫','💯','💢','♨️','🚷','🚯','🚳','🚱','🔞','📵','🚭','❗','❕','❓','❔','‼️','⁉️','🔅','🔆','〽️','⚠️','🚸','🔱','⚜️','🔰','♻️','✅','🈯','💹','❇️','✳️','❎','🌐','💠','Ⓜ️','🌀','💤','🏧','🚾','♿','🅿️','🛗','🈳','🈂️','🛂','🛃','🛄','🛅','🚹','🚺','🚼','⚧','🚻','🚮','🎦','📶','🈁','🔣','ℹ️','🔤','🔡','🔠','🆖','🆗','🆙','🆒','🆕','🆓','0️⃣','1️⃣','2️⃣','3️⃣','4️⃣','5️⃣','6️⃣','7️⃣','8️⃣','9️⃣','🔟','🔢','#️⃣','*️⃣','⏏️','▶️','⏸','⏯','⏹','⏺','⏭','⏮','⏩','⏪','⏫','⏬','◀️','🔼','🔽','➡️','⬅️','⬆️','⬇️','↗️','↘️','↙️','↖️','↕️','↔️','↪️','↩️','⤴️','⤵️','🔀','🔁','🔂','🔄','🔃','🎵','🎶','➕','➖','➗','✖️','♾','💲','💱','™️','©️','®️','〰️','➰','➿','🔚','🔙','🔛','🔝','🔜','✔️','☑️','🔘','🔴','🟠','🟡','🟢','🔵','🟣','⚫','⚪','🟤','🔺','🔻','🔸','🔹','🔶','🔷','🔳','🔲','▪️','▫️','◾','◽','◼️','◻️','🟥','🟧','🟨','🟩','🟦','🟪','⬛','⬜','🟫','🔈','🔇','🔉','🔊','🔔','🔕','📣','📢','💬','💭','🗯','♠️','♣️','♥️','♦️','🃏','🎴','🀄','🕐','🕑','🕒','🕓','🕔','🕕','🕖','🕗','🕘','🕙','🕚','🕛','🕜','🕝','🕞','🕟','🕠','🕡','🕢','🕣','🕤','🕥','🕦','🕧'
              ].map((emoji) => (
                <button
                  key={emoji}
                  onClick={() => {
                    textEmoji.addEmoji(emoji);
                    setShowEmojiPicker(false);
                  }}
                  className="text-2xl p-1.5 hover:bg-gray-100 rounded-lg transition-colors active:scale-95"
                >
                  {emoji}
                </button>
              ))}
            </div>
            <button
              onClick={() => setShowEmojiPicker(false)}
              className="w-full mt-4 px-4 py-2 bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300 font-medium sticky bottom-0"
            >
              {t('mobile.close')}
            </button>
          </div>
        </div>
      )}

      {/* Sticker picker */}
      <StickerPicker
        show={showStickerPicker}
        onClose={() => setShowStickerPicker(false)}
        onSelectSticker={(stickerId, category) => {
          stickers.addSticker(stickerId, category);
        }}
      />
      
      {/* New Composition Modal - shown at startup */}
      <NewCompositionModal
        show={showNewComposition}
        isLandscape={isLandscape}
        onSelectFree={handleStartFreeMode}
        onSelectGrid={handleStartGridMode}
        onClose={() => setShowNewComposition(false)}
        canCancel={canCancelNewComposition}
      />

      {/* Grid selector modal - for changing grid after starting */}
      <GridSelector
        selectedGridId={grid.selectedGridId}
        onSelectGrid={grid.selectGrid}
        show={showGridSelector}
        onClose={() => setShowGridSelector(false)}
      />
    </div>
  );
};


export default PixCollage;
