# Task 3 Report

## Status

Implemented and committed as `feat: present notes as responsive cards`.

## Changes

- Added a Catatan toolbar with the current item count and primary `Tambah catatan` action.
- Kept the existing editor, customizer, loading, empty, auth, and persistence flows unchanged.
- Changed Catatan items to responsive auto-fit cards.
- Made Edit and Hapus actions explicitly labeled while preserving their existing handlers and busy state.
- Added mobile toolbar wrapping, card sizing, hover, and existing global focus styling support.

## Verification

- `npm run build` — passed.
- `node --test src/lib/notesTodosBoard.test.js` — 1 passed, 0 failed.
- `git diff --check` — passed.
- Playwright mobile smoke check for `/notes` — passed: unauthenticated state readable and no console errors.

## Concerns

- Authenticated add, edit, delete, and customizer persistence could not be exercised in this environment because Google auth/data are unavailable. Their existing handlers and persistence calls were not changed.
- `npm ci` reported 6 existing dependency audit findings (2 moderate, 4 high); no dependency changes were made.

## Fix Round 1

### Review finding

> Medium — the Catatan “Tambah catatan” button resets state but does not take the user to the editor, especially on mobile.

### Fix

- Added a ref to the existing editor.
- After `Tambah catatan` resets the form, the editor scrolls into view and focus moves to its first input, textarea, or select.
- Reduced-motion users receive an instant scroll; when no field exists, the editor section receives focus.
- No routes, persistence calls, or existing states were changed.

### Verification

- `npm run build` — exit 0; Vite transformed 1043 modules and generated the production build.
- `node --test src/lib/notesTodosBoard.test.js` — 1 passed, 0 failed.
- `git diff --check` — passed before commit.

## Fix Round 2

### Review finding

> The focus selector searches the whole editor and can focus a hidden input inside the collapsed Kustomisasi form details.

### Fix

- Scoped the first-control lookup to `form input, form textarea, form select`, so only the actual note/task form can receive initial focus.
- Preserved editor scrolling, reduced-motion handling, and the existing persistence flows.

### Verification

- `npm run build` � passed; Vite transformed 1043 modules and generated the production build and legal-page SPA entries.
- `node --test src/lib/notesTodosBoard.test.js` � 1 passed, 0 failed.
- `git diff --check` � passed.
