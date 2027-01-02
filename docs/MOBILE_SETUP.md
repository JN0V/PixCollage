<!-- workline
sources: [capacitor.config.ts, package.json, vite.config.ts]
checked: 5020caf
judged: c8e33f8
-->
# Mobile Packaging with Capacitor

This project can be embedded into native shells using Capacitor.

## 1) Install dependencies

```bash
npm install
```

This installs Capacitor and its Android platform. The Android project is already
in `android/`: there is nothing to add.

The iOS project is not in the repository. To create it in `ios/`:

```bash
npm install @capacitor/ios@7
npx cap add ios
```

Keep the `@7`: the iOS package must have the same major version as
`@capacitor/core`. Building the app then takes a Mac with Xcode and CocoaPods.

## 2) Configuration

A `capacitor.config.ts` is provided at repo root:

```ts
const config = {
  appId: 'com.jn0v.pixcollage',
  appName: 'Pix Collage',
  webDir: 'dist',
  server: { androidScheme: 'https' },
};
export default config;
```

Vite builds to `dist` by default. No extra config required.

## 3) Build and sync

```bash
npm run build
npx cap sync
```

## 4) Open native projects

```bash
npx cap open android
npx cap open ios      # on a Mac, once the iOS project is created
```

## Notes
- For mobile gestures, the canvas container disables browser gestures to improve UX.
- If you need file system or camera access later, install corresponding Capacitor plugins and request permissions in native projects.
- For production builds, run `npm run build` first, then `npx cap copy`/`npx cap sync`.
