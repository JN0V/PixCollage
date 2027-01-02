<!-- workline
sources: [package.json, src/components/PixCollage.tsx, src/i18n/config.ts, capacitor.config.ts]
checked: 7a5bd7e
judged-in-parts: f5e6bfc
reader: 5422e4570641
-->
# PixCollage

A modern, mobile-first photo collage application built with React, TypeScript, and Konva.

**Try it in your browser:** https://jn0v.github.io/PixCollage/

## Features

- 📸 **Image Management**: Add, crop, rotate, and resize images
- 🎨 **Filters & Effects**: Apply brightness, contrast, saturation, blur, grayscale, and sepia
- ✏️ **Text & Emojis**: Add customizable text and 500+ emojis to your collages
- 🌍 **Internationalization**: Full support for English and French
- 📱 **Mobile-First**: Optimized UI for mobile devices with touch gestures
- 💾 **Export**: Export your collages as high-quality PNG images
- 🎯 **Layer Management**: Control z-order (send forward/backward)

## Tech Stack

- **React** 19 + **TypeScript** - Modern UI framework with type safety
- **Vite** - Lightning-fast build tool
- **Konva** + **react-konva** - Canvas manipulation and rendering
- **TailwindCSS** - Utility-first CSS framework
- **i18next** - Internationalization framework
- **Capacitor** - Native mobile app capabilities
- **React Dropzone** - Drag-and-drop file uploads

## Getting Started

### Prerequisites

- Node.js 20.19+ or 22.12+, and npm
- Android SDK (for mobile build)

### Installation

```bash
# Install dependencies
npm install

# Run development server
npm run dev

# Build for production
npm run build
```

### Mobile Build (Android)

```bash
# Build web assets
npm run build

# Sync with Capacitor
npx cap sync android

# Build APK
cd android && ./gradlew assembleDebug

# Install on device
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

#### Release version and update check

A release build is given its version from outside: `VITE_APP_VERSION` to the web build, and the Gradle properties `appVersionName` and `appVersionCode` to the APK. Without them the APK says version `1.0` (code `1`).

```bash
VITE_APP_VERSION=1.2.3 npm run build
npx cap sync android
cd android && ./gradlew assembleRelease -PappVersionName=1.2.3 -PappVersionCode=10203
```

The Android app built with a `VITE_APP_VERSION` asks GitHub for the [latest release](https://github.com/JN0V/PixCollage/releases/latest):

- **When**: at start and each time it comes back to the screen, once a day at most. An ask that failed, as with no network or no answer within 30 seconds, is made again on the next return.
- **Banner**: when that release is newer and holds `PixCollage.apk`, a small banner offers it.
  - **Update** opens the APK in the phone's browser.
  - **Later** offers no version for seven days, even when tapped while an ask is running.
- **Nothing shows**: without network, or on the website.
- **Never checks**: a build without `VITE_APP_VERSION`.

Each change of the app on `main` publishes a pre-release, which the app does not offer. To offer one, with all the changes before it, make the newest one the latest release, `vX.Y.Z` being its tag:

```bash
gh release edit vX.Y.Z --prerelease=false --latest
```

Its notes list only the changes since the test version before it: write them again from the last version offered.

Keystores (`*.jks`, `*.keystore`) are never checked in.

## Project Structure

```
src/
├── components/
│   └── PixCollage.tsx      # Main collage component
├── i18n/
│   ├── config.ts           # i18next configuration
│   └── locales/            # Translation files (en, fr)
├── hooks/                  # Custom React hooks
├── types/                  # TypeScript type definitions
└── utils/                  # Utility functions

resources/
└── icon.svg               # App icon

android/                   # Android native project
```

## Key Features Details

### Canvas Elements

The application supports four types of elements:
- **Images**: Full editing capabilities (crop, filters, transforms)
- **Text**: Editable text with custom styling
- **Emojis**: 500+ emojis as decorative elements
- **Stickers**

### Filters

Available filters for images:
- Brightness (0 to 200, default 100)
- Contrast (0 to 200, default 100)
- Saturation (0 to 200, default 100)
- Blur (0-20px)
- Grayscale (toggle)
- Sepia (toggle)

### Internationalization

- Auto-detection of browser/system language
- Manual language switcher
- Supported languages: English (en), French (fr)
- All UI elements fully translated

## License

MIT License - See LICENSE file for details
