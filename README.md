# WARMTH — Intelligent Winter Relief Coordination Network
Matches donated winter essentials to shelter needs, explains each suggestion, prevents double-allocation and double-claiming, and verifies
pickup/delivery with signed expiring QR codes. Coordinators always make the final decision. **All bundled data is fictional demonstration data.**

## Honest status
Verified locally: 18 unit tests, 10 integration tests (real AWS SDK against a DynamoDB-compatible emulator, *moto*, not real AWS), frontend type-check + production build,
and a scripted end-to-end run through the demo API (reserve -> 2 simultaneous claims -> QR pickup -> QR delivery -> analytics).
**Not verified:** anything on real AWS (never deployed), browser/mobile UI behaviour (no browser was available), camera QR scanning, weather call.
**Not built:** Cognito sign-in in the UI (API-side authorizer is configured; UI runs in demo mode only), user/role management, SNS emergency alerts
(emergency *page* exists), offline queue covers claims only, hash-chained audit, item-condition and volunteer-availability in matching.

## Run locally (no AWS needed)
```bash
pip install "moto[server]"; moto_server -p 5001 &          # DynamoDB-compatible emulator
cd backend && npm i
export DYNAMO_ENDPOINT=http://127.0.0.1:5001 AWS_ACCESS_KEY_ID=x AWS_SECRET_ACCESS_KEY=x AWS_REGION=us-east-1
npm run seed -- --create-tables      # fictional Ahmedabad demo data
npm run dev                          # demo API on :8787 (refuses to run without DEMO_MODE=1)
cd ../frontend && cp .env.example .env && npm i && npm run dev   # open the printed URL, pick a demo account
```
Tests: `cd backend && npm test` (unit) · `npm run test:integration` (needs the emulator env above) · `cd frontend && npm run build`.
For a stronger check, point `DYNAMO_ENDPOINT` at DynamoDB Local or a real test table.

## Deploy to AWS (not yet done)
1. `aws ssm put-parameter --name /warmth/qr-secret --type SecureString --value "$(openssl rand -hex 32)"`
2. `cd backend && npm i && cd .. && sam build && sam deploy --guided` (all tables are on-demand; the stack uses no always-on paid resources). Review `template.yaml` first.
3. Create users in the Cognito pool with attributes `custom:role` (NGO_ADMIN | COLLECTION_CENTRE | SHELTER | VOLUNTEER) and `custom:entityId` (centre/shelter ID). Note: `custom:` attributes need the `custom:` prefix and must be added to the app client's readable attributes so they appear in the ID token.
4. Seed (optional demo data): run `npm run seed` with real AWS credentials and table env vars set; it writes only `demo:true` items.
5. Frontend: connect the repo to Amplify Hosting (`frontend/amplify.yml`), set `VITE_API_URL` to the `ApiUrl` output. Cognito sign-in must be added to the UI before production use.
6. Subscribe emails/SMS to the `AlertsTopic` SNS topic if you want task alerts.

## API (all routes require a Cognito JWT; role enforced in Lambda)
| Route | Roles | Purpose |
|---|---|---|
| POST /donations | centre*, admin | register bundle (idempotent by bundleId) |
| GET /inventory · POST /inventory/{id}/adjust | centre*, admin | stock list / atomic adjust (never negative) |
| POST /requests · PUT /requests/{id} · GET /requests | shelter*, admin | shelter needs (*scoped to own entity) |
| GET /recommendations | admin | explainable matches |
| POST /reservations | admin | accept a match: atomic stock + request allocation + task |
| GET /tasks[?mine=1] · POST /tasks/{id}/claim | volunteer, admin | open tasks / atomic claim (409 on conflict) |
| GET /tasks/{id}/qr | volunteer(own), admin | signed 24h QR token |
| POST /tasks/{id}/pickup · /deliver | centre · shelter | verify QR; duplicates rejected |
| GET /analytics · GET /audit?entityId= | admin | live impact / audit trail |
| POST/GET /entities | admin / all | centres and shelters |

## Data model
Inventory(pk; GSI byCategory) · Requests(pk; GSI byStatus) · Deliveries(pk; GSI byStatus by expiresAt) · Entities(pk; GSI byType) · ActivityLogs(pk entity, sk time). No scans. Details: `ARCHITECTURE.md`.

## Attribution
Built with AI assistance (Claude). Open source: React, Vite, Leaflet, OpenStreetMap tiles, Recharts, qrcode, Zod, AWS SDK v3, Vitest, moto (test emulator). Weather: Open-Meteo.
