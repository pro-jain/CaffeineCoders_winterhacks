# WARMTH prototype update

## What changed
- Added a dedicated **Our impact** page and a separate **About** page.
- Added community/collection/shelter imagery and a dark winter-night visual theme with brighter mint accents.
- Added a three-language switch (English, Hindi, Telugu). Core navigation, roles and common actions are translated; longer explanatory copy is currently English.
- Removed visible sample-password text and visible environment/demo labels. Role selection remains a prototype workspace-entry flow, not production authentication.
- Replaced manual QR text pasting with camera scanning plus QR image upload. Image decoding uses `jsqr`.
- Removed the persistent notification indicator and replaced the notification action with a no-new-notifications message.
- Updated navigation icons to match inventory, shelter, delivery, map and verification tasks.
- Updated sample collection-point and shelter names. The Impact page clearly labels its figures and organisations as illustrative sample records.

## Inventory and claim safety
- `backend/src/tasks.ts` `reserve()` uses a DynamoDB transaction to decrement available stock, increment reserved stock, create the delivery, and increment the shelter request's allocated quantity together.
- `claim()` changes a delivery from `OPEN` to `CLAIMED` only when the status is still `OPEN` and the reservation has not expired. Concurrent volunteers cannot both win; later attempts receive a conflict.
- `backend/src/ops.ts` `updateRequest()` checks the allocated quantity as part of its optimistic concurrency condition and rejects a request change that would reduce the need below already allocated quantities.
- Pickup QR verification re-reads the linked shelter request and adds a transactional condition check so a changed request cannot silently pass based on stale data.
- Final delivery QR verification updates delivered inventory and shelter request counters atomically.
- Offline claims are provisional until the server accepts them after sync.

## Local setup
From `frontend`, run `npm install` (not `npm ci` if your existing lockfile predates the `jsqr` dependency), then `npm run dev`.
From `backend`, use the existing local DynamoDB/Moto environment and run the seed script again to refresh the sample records.

## Prototype limitations to disclose when pitching
- The current role selector is a local prototype access mechanism. It is not production authentication; connect Cognito or another trusted identity provider before deployment.
- The Impact page contains illustrative sample data and stock photography, not verified real-world partners or impact totals.
- A request cannot be reduced below quantities already allocated to deliveries. There is not yet a complete cancellation/return workflow for a delivery that has already been picked up.
- A full production build/test run was not possible in this environment because dependencies were incomplete and the npm registry was unreachable. TypeScript/TSX syntax transpilation completed without syntax diagnostics.
