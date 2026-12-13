# iCalendar Architecture Specification

## 1. Core Platform & Build Targets
- **App Identity**: `com.joyousure.icalendar` (`iCalendar`), `webDir: "dist"`, `bundledWebRuntime: false`.
- **Android 9+ & SDK 35/36 Native Baseline**: Vite compiles to `chrome79` (`build.target: 'chrome79'`) with unified Capacitor v7 (`@capacitor/core`, `@capacitor/cli`, `@capacitor/android`, `@capacitor/ios`, `@capacitor/app`, `@capacitor/filesystem`, `@capacitor/keyboard`, `@capacitor/local-notifications`, `@capacitor/share`, `@capacitor/splash-screen`, `@capacitor/status-bar` aligned on v7), Java 21, and Gradle 8.11+.
- **PWA vs. Capacitor Runtime Isolation**:
  - `npm run build`: Web build with Workbox PWA offline precaching (`vite build`).
  - `npm run build:cap`: Native Capacitor build (`vite build --mode capacitor`) with `base: './'` and `VitePWA` disabled so `./registerSW.js` and SW caches are omitted from the native bundle.
  - Native launches also defensively clean any legacy Service Worker registrations via `cleanupNativeServiceWorkersIfNeeded()`.
- **Automated Gate**: `scripts/verify-arch.mjs` runs before `build` and `build:cap`. Any relative `/api/` client fetch, legacy branding, Capacitor major-version skew, missing `assetLoader.ts`, missing lazy-loaded views, invalid runtime JSON packs, or leftover template artifacts fails the build immediately.

## 2. Module Boundaries & Data Architecture
- **Core Calendar Shell (Eager Entry)**: `MonthView`, `Header`, `BottomDock`, `CrossTimezoneSidebar`, `NotificationToast`, `systemBack`, and `offlineDb` core stores load immediately for fast first paint.
- **Lazy Feature & Tool Chunks (`React.lazy` + `Suspense` + `ShimmerSkeleton`)**:
  - `WeekView`, `DayView`, `YearView`, `AgendaView`, `ExploreLearningView`, `ToolsView`, `SettingsView`, `WeatherModal`, `WorldClockModal`, `HealthModal`, `LawsModal`, `ExploreEnglishModal`, `RatesPanel`, `MetalArbitrageTerminal`, `AccountingPanel`, `AppleNotesWorkspace`, `OpinionsHubPanel`, `PolymarketPulsePanel`, `TravelPanel`, `SpeedTestPanel`, `LifeGuidePanel`, and modal dialogs load dynamically on demand.
  - `vite.config.ts` splits `vendor-react`, `icons`, `finance-core`, `i18n-pack`, `laws-data`, `explore-english-data`, and `lunar-weather` cleanly via `manualChunks(id)`.
- **Concurrency-Safe Offline Packs (`src/utils/assetLoader.ts`)**:
  - Static large packs (`lifeGuideBook.json`, `lifeGuideDocs.json`, and K12 taxonomy/question JSONs under `public/data/` and `public/k12-data/`) are externalized out of JS bundles and loaded on demand through `loadJsonAsset` / `loadK12JsonAsset` with in-flight Promise deduplication, bounded memory caching, XMLHttpRequest/fetch fallback, and IndexedDB persistence.
- **Resource & Hardware Safety**:
  - `ambientAudio.ts` and `whiteNoiseAudio.ts` share a single global `AudioContext` (`getSharedAudioContext()`).
  - `SpeedTestPanel.tsx` and `webrtcProbe.ts` cancel all `AbortController` streams, timers, and `RTCPeerConnection` instances on exit, tab switch, or `document.hidden`.
- **Client-Direct Scraping & Graceful Degradation**: `src/services/opinions/*` and `financeService.ts` / `travelLiveSync.ts` use `CapacitorHttp` on native devices and fall back cleanly to `public/data/opinions.json`, `macro.json`, and IndexedDB offline archives when offline.

## 3. Native Safe Area, Permissions & Back Navigation
- **StatusBar & Edge-to-Edge (`StatusBar.overlaysWebView: false`)**: Top sticky headers (`IosNavChrome`, `Header`) use `var(--safe-top, env(safe-area-inset-top))` and bottom floating `BottomDock` respects `env(safe-area-inset-bottom)`. `Keyboard.resize: "body"` prevents input occlusion.
- **Unified Back Stack**: Hardware Android back button (`@capacitor/app`), edge swipe, `Escape`, and `[data-back="true"]` buttons coordinate through `src/utils/systemBack.ts` before prompting double-back exit at root.
- **Files & Notifications**: Exports use UTF-8 writes to `Directory.Cache` + native `@capacitor/share` (`fileTransfer.ts` / `icsExportImport.ts`). Reminders support `@capacitor/local-notifications` with Android 15/16 exact-alarm fallback (`systemNotifications.ts`).

## 4. Development, CI/CD & App Store Release Guide
- **Web Dev**: `npm run dev` (starts Express + Vite middleware on port `3000`).
- **Native Sync**: `npm run cap:sync` (or `npm run cap:android` / `npm run cap:ios`).
- **GitHub Actions Automated Debug APK (`.github/workflows/build.yml`)**:
  1. Sets up Node 22, Java 21 (`temurin`), Android SDK (API 35), and caches Gradle.
  2. Runs `npm run build:cap`, regenerates `android/` via `npx cap add android && npx cap sync android`, restores launcher icons, patches `variables.gradle` (`compileSdkVersion`/`targetSdkVersion` = `35`) and `AndroidManifest.xml` (`largeHeap`, `hardwareAccelerated`, `usesCleartextTraffic`, `RECORD_AUDIO`, `POST_NOTIFICATIONS`, `SCHEDULE_EXACT_ALARM`, `USE_EXACT_ALARM`).
  3. Compiles `./gradlew assembleDebug --no-daemon` and uploads artifact `iCalendar-android-debug`.
- **Signed Release Build (`.aab` for Google Play / `.ipa` for App Store)**:
  - **Android `.aab`**: Run `npm run cap:sync`, open `android/` in Android Studio (or set `RELEASE_KEYSTORE_*` signing config in `android/app/build.gradle`), and run `./gradlew bundleRelease` to output `android/app/build/outputs/bundle/release/app-release.aab`.
  - **iOS `.ipa`**: On macOS with Xcode 16+, run `npm run build:cap && npx cap add ios && npx cap sync ios && npx cap open ios`, configure Signing & Capabilities (Push/Local Notifications, App Icons), then use **Product → Archive** and **Distribute App** to export `.ipa` or upload to App Store Connect.
