# Task 4 Report: To Do status changes and board visuals

## Scope

Implemented Task 4 in the requested branch worktree. Existing routes, item fields, `saveNotesTodosItem` persistence, and spreadsheet/calendar integrations remain unchanged.

## Changes

- Added `persistOptimisticMove` around the existing `moveItemToStatus` helper, including an optimistic callback and rollback result for rejected persistence.
- Updated `NotesTodosPage` so To Do status changes render locally before saving, replace with the persisted item on success, and restore the exact prior item with an error message on failure.
- Kept status values and `__status` / `__done` persistence compatible with the existing data model.
- Added drop-target highlighting, drag-state feedback, labelled columns, item labels, busy state, and clearer column counts.
- Improved card spacing, focus-within visibility, touch target sizing, column styling, and narrow-screen horizontal board scrolling.
- Added a regression test covering optimistic state and rollback after persistence rejection.

## Verification

- `node --test src/lib/notesTodosBoard.test.js` — 2 tests passed.
- `npm run build` — passed; Vite production build and postbuild completed.
- `git diff --check` — passed with no whitespace errors.
- Browser smoke check with the webapp-testing helper at `/todos`, 390px wide — unauthenticated workspace state rendered and document width did not exceed viewport width.

## Notes

Authenticated drag/drop and select persistence require a connected Google session, so the browser smoke check covered the available unauthenticated route state and responsive overflow behavior. No dependencies were added.

## Fix round 1: concurrent move rollback

- Changed rejection handling to restore only the failed item through a functional update against current React state; successful persistence also updates only its item, avoiding stale-array replacement.
- Added regression coverage where a second item moves during the first item's pending save and remains moved after that save rejects.
- Verification: node --test src/lib/notesTodosBoard.test.js (3 passed); npm run build (passed); git diff --check (passed).
