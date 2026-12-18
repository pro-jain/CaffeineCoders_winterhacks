# WARMTH — project checklist (updated 2026-12-18)
COMPLETED = built and verified as stated | PARTIAL = see note | NOT STARTED

## Frontend (built; type-checks and builds; NOT tested in a browser)
Landing, demo sign-in, role dashboards/nav, centre inventory + donation form, shelter requests (create/update), matching with accept/modify/reject, map (Leaflet/OSM),
delivery claim + tracking, QR show/scan (camera where supported, paste fallback), impact analytics (Recharts), audit search, English/Hindi, offline claim queue + sync, emergency page,
weather panel (Open-Meteo, source+time, graceful fallback), toasts, loading/empty/error states, mobile layout: PARTIAL (all implemented, none verified in a real browser)
Cognito sign-in UI: NOT STARTED. Hindi covers navigation and main actions, not every sentence. Offline: claims only.
## Backend: COMPLETED for the 17 routes in README (emulator-tested). User/role management, SNS emergency alerts, entity update/delete: NOT STARTED
## Data: tables/GSIs/conditional writes/transactions/idempotency/expiry/allocation binding: COMPLETED (emulator). Seed: COMPLETED
## AWS: SAM template passes cfn-lint; NEVER deployed or verified on AWS. SSM QR secret, SNS, least-privilege IAM: written, unverified. Amplify: amplify.yml written, not connected.
## Tests: 18 unit + 10 integration (moto emulator) + scripted E2E: passing. DynamoDB Local / real AWS run: BLOCKED (not downloadable in sandbox)
## Docs: README, ARCHITECTURE (+mermaid diagram), API table, DEMO_SCRIPT: COMPLETED
