# Changelog

All notable changes to PixCollage will be documented in this file.

A change the app's user sees also gets its sentence for the Android app's "What's new" window: add an entry at the top of `WHATS_NEW` in `src/data/whatsNew.ts`, with an id of its own and one short plain sentence in English (`en`) and in French (`fr`), written for the app's users, not the pull request's title. Give it no version number: the version is chosen when the app is published.

## [Unreleased]

### Added

**What's new on Android**
- After an update, the Android app tells once, at its first start, what changed since the version last opened, in a short sentence each, newest first, in English or in French; nothing at the first install, nothing on the website, and with or without network (#94)

**Background colour**
- The collage now has a white background by default, behind and between the photos, instead of being saved transparent there; another colour is chosen under "Background" in the size menu, and "None" gives the transparent image back (#92)

**Update check on Android**
- The Android app says when a newer version is published on GitHub, with "Update" (opens the new APK) and "Later" (asks again in seven days); once a day at most, never on the website
- It also asks when coming back to the app left open, not only at start (#46)
- The APK carries its real version, handed over by the build (`appVersionName`, `appVersionCode`), instead of always "1.0"

**Grid System for Collage Layouts** 🎨
- 13 predefined grid templates for structured photo collages
- Grid types: Free mode, 2/3 columns/rows, 2×2 grid, hero layouts, asymmetric, mosaic
- Visual grid selector with live preview of each template
- Grid overlay on canvas showing zones with dashed borders
- Snap-to-grid functionality for automatic image placement
- Auto-fill feature to quickly populate all grid zones
- Zone-based image assignment system
- Relative positioning (0-1) adapts to any canvas size
- `useGrid` hook for grid state and zone management
- `GridSelector` component with thumbnail previews
- `GridOverlay` component for visual zone representation

**Code Organization**
- Extracted types to `src/types/canvas.ts` and `src/types/grid.ts`
- Created `useImageHandlers` hook for image loading utilities
- Integrated `MobileFiltersPanel` component

### Fixed
- In crop mode, a tap on another photo, a text, an emoji, a sticker or the empty canvas no longer changes anything: the crop stays on its photo until "Apply" or "Cancel", which give that photo back its angle, and the other photo is no longer turned or cut to a strip (#99)
- In English, the phone toolbar's text and new collage buttons now read "Text" and "New" instead of "Texte" and "Nouveau"; they still read "Texte" and "Nouveau" in French (#109)
- Filter panel labels, its reset button and close hover text, and the canvas size dialog title are now translated (no more French or raw keys such as `mobile.reset` and `canvas.size` in English)
- Short messages show again for 2.2 seconds, above the export window: images added, where an Android export was saved or that saving and sharing were unavailable, and the web export download (lost since 1.2.0)
- A free mode export now keeps the texts, emojis and stickers placed beside the photos, instead of cutting the image to the photos' box
- A free mode export no longer cuts the accents and tails of a text at the edge of the content, and saves the whole canvas again when it holds no photo nor sticker
- A free mode export of a text inside a photo stops at the photo again, with no empty strip at its edge: the export keeps each text's letters whole as its font draws them at the export's size and on screen, the larger of the two on each side (accents, tails, italic letters), whatever the font and the distance to a photo's edge, and keeps a margin of a quarter of the font size where a text goes past the photos
- On a phone held upright, the effects panel can be used again: the toolbar steps aside while it is open and comes back, open or folded as it was, when it closes (#49)
- A free mode export keeps the photos' detail: content less than 1080 px on its longest side on the canvas is saved 2160 px on that side (one photo shown 360×270 gives 2160×1620 px instead of 720×540), as a full 1080×1080 canvas already is. On the 800×600 canvas, a full canvas or a text alone is now saved 2160×1620 instead of 1600×1200. Content 1080 px or longer is saved at twice its size, as before: a full 1080×1080 or 1080×1920 canvas is saved 2160×2160 or 2160×3840, and grid mode is unchanged (#51)
- A turned photo keeps its angle after a crop once the red box was resized or moved, on "Apply", "Cancel" and a crop that fails, and the part kept is drawn where it was before "Crop" (#50)
- "New" no longer empties the collage at once: the collage is emptied only when Free Mode or a layout is chosen, and the window's "Cancel" goes back to it as it was (#61)
- Adding a text opens its editor at once on that new text; the words typed no longer go to the text added before it, and "Cancel" keeps the new text, selected (#66)
- On a phone held upright, the collage opens whole above the open toolbar (about 30% for 1080×1080, 20% for 1080×1920) when the first element is put on an empty free canvas, a layout is chosen or the canvas size changes, shown from its top-left; the work area ends at the open toolbar's top edge, so at 100% the canvas's bottom can be scrolled into view. The fit never goes above 100% nor under 20% (on a smaller screen the canvas opens at 20% from its top-left, the rest reached by scrolling); a second or later photo no longer scrolls a fitted canvas off the screen; and "Zoom+" and "Zoom-" still step by 10 points. In a window with room for the canvas and its margins (1500×1400 or larger), the collage opens at 100% again instead of 96%, where the page has room for it without scrolling as a whole; with the toolbar open at the side, the canvas is fitted in the width the toolbar leaves, clear of it (#73)
- Letting go of a crop handle no longer moves the red box: the sides not dragged stay where they were and the dragged side stays under the finger, so "Apply" keeps exactly what the box framed instead of cutting a strip off the photo's left and top (#77)
- A grid saved before every cell is filled no longer shows the "+" button and the tint of its empty cells: they are hidden while the image is made and shown again after, also when saving fails; the lines between the cells stay as chosen under "Lines" (#68)
- In grid mode, changing the layout keeps the photos already placed: each goes into a cell of the new layout, in the order of the old cells, covering it, centred and straight; photos the new layout has no room for are kept and come back in the next layout that has room. A photo put aside this way is no longer selected, so "Delete" cannot remove a photo nobody sees. Texts, emojis and stickers stay where they were, free mode is unchanged, and a new start still begins with empty cells (#72)
- When the image of a collage cannot be made, the "Export in progress..." window closes by itself instead of staying open for good: a message says the export failed, the selection is given back and "Export" can be tapped again (#86)
- An export whose image comes out empty (what Chromium gives for a canvas too large) no longer saves a 0-byte file nor says "PNG export downloaded": it says the export failed; a failure while measuring the content or saving the file also closes the window and says so (#89)
- The text editor shows "Apply" and "Cancel" as soon as it opens, on a phone too, and keeps them in place below the fields, which scroll above them (#100)
- The "Contrast" slider changes the photo again: at 0 % its light and dark parts become one grey, at 200 % they are strongly contrasted, on screen and in the saved image (#108)
- The Android app is built with Capacitor 7.6.9 instead of 7.4.4, which closes a published hole: a link to Capacitor's internal HTTP proxy path could load a remote page with the app's own rights (GHSA-rvm3-566m-v7fv, CVE-2026-103922)

## [1.2.0] - 2025-11-09

Major code refactoring and multi-touch gesture improvements.

### Added

**Centralized Logger**
- Logger utility (`src/utils/logger.ts`) for consistent log formatting
- All logs prefixed with `[PixCollage]` for easy filtering with `adb logcat`
- Category-based logging (GESTURE, DRAG, IMAGE, CANVAS, FILTER, EXPORT, ERROR)
- Enable/disable logging globally

**Component Refactoring**
- Created `MobileToolbar` component for mobile-specific UI
- Created `DesktopSidebar` component for desktop-specific UI
- Created `MobileFiltersPanel` component for mobile filter controls
- Created `ZoomControls` component for zoom functionality
- Created `LanguageSelector` component for language switching
- Created `CanvasSizeSelector` component for canvas size presets
- Created `useCanvasElements` hook for canvas state management
- Reduced `PixCollage.tsx` from 1540 to ~1000 lines

**Testing**
- Unit tests for `useMultiTouchGestures` hook
- Test coverage for multi-touch activation/deactivation
- Edge case testing (null refs, disabled state)

### Changed

**Multi-Touch Gesture Handling (v3)**
- Robust multi-touch state management with double protection
- Reset multi-touch when `TouchStart` occurs with < 2 fingers during active multi-touch
- Reset multi-touch when `TouchEnd` brings finger count below 2
- Fixed drag conflicts after pinch/rotate gestures
- Immediate drag availability after multi-touch ends
- Detailed logging for gesture debugging (`wasActive` state)

### Fixed

- Multi-touch gesture conflict preventing drag after pinch/rotate
- Drag not working after complex manipulation sequences (drag → pinch → agrandir)
- Inconsistent state during finger fluctuations in multi-touch
- Missing French translation for `mobile.delete` → "Supprimer"

## [1.1.0] - 2025-11-08

Major UX improvements for mobile and desktop.

### Added

**Canvas Size Selection**
- 7 predefined canvas formats (Instagram Post/Story, Facebook, Portrait, Landscape, Square, Default)
- Canvas selector in top-right corner
- Size indicator badge shows dimensions and zoom percentage
- Fixed canvas size (no longer auto-resizes on rotation)

**Zoom Controls**
- Zoom in/out buttons (20% to 200% range)
- Reset to 100% (1:1)
- Fit to screen (automatic best zoom)
- Zoom controls floating on left side
- Real-time zoom percentage display

**Responsiveness Improvements**
- Portrait/landscape mode detection
- Mobile toolbar adapts to orientation:
  - Portrait: bottom bar (3 columns)
  - Paysage: right sidebar (2 columns)
- Collapsible mobile toolbar with expand/collapse buttons
- Desktop sidebar hidden on mobile devices

**Canvas Visibility**
- Visible indigo border (4px) around canvas
- Canvas dimensions badge always visible
- Zoom percentage in real-time
- Clear delimitation of work area

**UX Fixes**
- Buttons moved below notch/camera area (safe zone)
- Fixed touch target accessibility on Pixel 9
- Improved mobile toolbar placement

**Filter Performance**
- Filters remain visible during manipulation
- Debounce optimization (300ms)
- No clearCache during drag/transform
- Smooth filter application

### Changed
- Default canvas size: 1080×1080 (Instagram square)
- Canvas no longer auto-resizes on device rotation
- Mobile toolbar can be hidden for full canvas access

### Fixed
- Filters disappearing when moving images
- Buttons hidden by device notch/camera
- Canvas limits not visible
- Mobile toolbar blocking canvas access

## [1.0.0] - 2025-01-07

Initial release of PixCollage - a modern, mobile-first photo collage application.

### Features

**Image Management**
- Add images via drag-and-drop or file picker
- Crop, rotate, and resize images
- Full transform controls (move, scale, rotate)
- Layer management (send forward/backward, delete)

**Filters & Effects** (Images only)
- Brightness (-100 to +100)
- Contrast (-100 to +100)
- Saturation (-100 to +100)
- Blur (0-20px)
- Grayscale (toggle)
- Sepia (toggle)

**Text & Emojis**
- Add editable text elements
  - Double-tap (mobile) or double-click (desktop) to edit
  - Edit button in mobile toolbar
  - Full transform controls
- 500+ emojis organized by categories
  - Smileys, hearts, animals, food, activities, travel, objects, symbols
  - Comprehensive scrollable picker
  - Full transform controls

**Internationalization**
- Auto-detection of browser/system language
- Manual language switcher
- Supported languages: English (en), French (fr)
- All UI elements fully translated

**Export**
- High-quality PNG export (2x pixel ratio)
- Export full canvas or content only
- Share functionality on mobile devices
- Download on desktop

**Mobile Optimization**
- Touch gestures support
- 2-row toolbar layout for better readability
- Context-aware actions based on selected element
- Optimized performance for mobile devices

### Technical Stack

- **Frontend**: React 18 + TypeScript + Vite
- **Canvas**: Konva + react-konva
- **Styling**: TailwindCSS
- **i18n**: i18next + react-i18next
- **Mobile**: Capacitor (Android)
- **Build**: Vite with Rolldown
