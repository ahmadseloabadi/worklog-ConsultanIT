# Task 2 Report: Add and Register the Service Worker

## Scope

Implemented only Task 2 from the PWA installability plan. Task 1's manifest and SVG icons were reused as the app-shell resources.

## Changes

### `public/sw.js`

- Added versioned cache `daily-worklog-v1`.
- Pre-caches the app shell relative to `self.registration.scope`: `/`, `index.html`, `manifest.webmanifest`, `icon-192.svg`, `icon-512.svg`, and `favicon.svg`.
- Handles `install` by populating the app-shell cache.
- Handles `activate` by deleting all older cache names and claiming existing clients.
- Handles same-origin navigation with a network-first request and cached `index.html` fallback when the network is unavailable.
- Handles same-origin static GET requests with cache-first behavior and runtime caching for successful network responses.
- Bypasses all non-GET requests, cross-origin requests, and same-origin `api`/`auth` path segments.

### `src/main.jsx`

- Registers `sw.js` after the window `load` event using `window.location.origin + import.meta.env.BASE_URL`.
- Swallows registration failures so service-worker support or registration errors do not block application startup.

## Verification

- `npm run build` — passed with exit code 0.
- Confirmed generated service worker exists at `dist/sw.js` (1,673 bytes).
- `git diff --check` — passed; only line-ending warnings were reported for the pre-existing `.gitignore` and modified `src/main.jsx` files.

## Notes and concerns

- The worker is intentionally limited to same-origin traffic; Google OAuth and Google API requests remain outside the worker cache path.
- Cache versioning currently uses the explicit `daily-worklog-v1` value. Increment it when changing pre-cached resources or cache behavior in a future release.
- The existing unrelated `.gitignore` working-tree modification was not staged or changed.
