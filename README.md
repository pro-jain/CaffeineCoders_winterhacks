# WARMTH — Winter Relief Coordination Network

> Built for the **WeMakeDevs AWS Winter Hackathon** (**Blanket Run** track) using **AWS Amplify**, **AWS Lambda**, **Amazon DynamoDB**, **Amazon API Gateway**, **Amazon Cognito**, **Amazon EventBridge**, **AWS SSM Parameter Store**, and **Amazon SNS**.

**Live Demo:** https://main.d6h1dt1569g2u.amplifyapp.com  
*(All bundled shelter, collection centre, and inventory records are fictional demonstration data.)*

---

## What It Solves

WARMTH helps volunteer groups turn donated blankets, jackets, and sweaters into verified shelter deliveries:

- **Collection points** log incoming winter essentials and see live `available`, `reserved`, `pickedUp`, and `delivered` stock (atomic non-negative adjustments).
- **Shelters** submit and update urgent supply requests with needed quantities, urgency tiers, and people supported.
- **NGO coordinators** review explainable matches ranked by urgency and distance, reserve stock, monitor **Active deliveries** (`OPEN`, `CLAIMED`, `PICKED_UP`), cancel unpicked tasks, or reroute in-transit deliveries mid-route.
- **Volunteers** claim open pickup tasks (with offline queue support), view assigned routes on the relief map, and present signed, expiring 24-hour QR codes verified at pickup and shelter arrival.

---

## Solving the Hard Part (Concurrency & Mid-Route Changes)

1. **Two volunteers claim the same bundle simultaneously:**
   - `POST /tasks/{id}/claim` executes a conditional DynamoDB `UpdateItem` (`#s = :open AND expiresAt >= :t`). Exactly one volunteer wins (`200 OK`); concurrent callers receive `409 CONFLICT`. Retries by the winning volunteer are idempotent.
   - `POST /reservations` uses a single `TransactWriteItems` call to decrement `Inventory.available`, increment `Inventory.reserved`, create the delivery (`attribute_not_exists(pk)`), and increment `Requests.allocated` atomically.
   - An **EventBridge** schedule (`rate(5 minutes)`) triggers `SweeperFn` to atomically expire unclaimed reservations after 15 minutes and restore stock.

2. **A shelter's needs change mid-route:**
   - `PUT /requests/{id}` enforces optimistic concurrency (`required = :r0 AND available = :a0 AND allocated = :al0`) and prevents reducing a shelter's need below quantities already allocated/in-transit.
   - At QR pickup (`POST /tasks/{id}/pickup`), a transactional `ConditionCheck` re-validates the shelter's request state before releasing stock.
   - `POST /tasks/{id}/cancel` atomically restores `Inventory.available` and `Requests.allocated` for `OPEN`/`CLAIMED` tasks (and blocks cancelling already-picked-up bundles).
   - `POST /tasks/{id}/reroute` atomically redirects `OPEN`, `CLAIMED`, or `PICKED_UP` deliveries to a new shelter/request, moves `allocated` between requests, updates the volunteer's destination, and scopes QR delivery scans so the previous shelter receives `403 FORBIDDEN`.

---

## AWS Architecture

```mermaid
flowchart LR
  User["Browser (React + Vite + Leaflet + QR)"] --> Amp["AWS Amplify Hosting (HTTPS)"]
  User -->|"Cognito SRP Sign-In"| Cog["Amazon Cognito User Pool"]
  User -->|"HTTPS + Cognito ID Token"| ApiGw["Amazon API Gateway (REST API)"]
  ApiGw --> ApiFn["AWS Lambda: ApiFn (Node.js 24)"]
  ApiFn --> Ddb["Amazon DynamoDB (5 PAY_PER_REQUEST tables)"]
  ApiFn --> Ssm["AWS SSM Parameter Store (/warmth/qr-secret)"]
  ApiFn --> Sns["Amazon SNS (AlertsTopic)"]
  Eb["Amazon EventBridge (every 5 min)"] --> Sweep["AWS Lambda: SweeperFn"] --> Ddb
  ApiFn & Sweep --> Cw["Amazon CloudWatch Logs"]
```

### DynamoDB Access Patterns (Zero Table Scans)
- **`Inventory`** (`pk`; GSI `byCategory`: `category`, `available`)
- **`Requests`** (`pk`; GSI `byStatus`: `status`, `urgencyRank`)
- **`Deliveries`** (`pk`; GSI `byStatus`: `status`, `expiresAt`)
- **`Entities`** (`pk`; GSI `byType`: `type`, `name`)
- **`ActivityLogs`** (`pk`: entityId, `sk`: timestamp#uuid)

---

## Repository Structure

```text
├── template.yaml          # AWS SAM infrastructure (DynamoDB, Cognito, API Gateway, Lambdas, EventBridge, SNS)
├── backend/
│   ├── src/               # Lambda router, atomic DynamoDB transactions, matching engine, sweeper, SSM/SNS helpers
│   ├── scripts/           # Local dev server, .env loader, idempotent demo seeder
│   ├── test/              # Vitest unit & DynamoDB integration tests (21 unit tests)
│   └── .env.example       # Local emulator environment template
└── frontend/
    ├── src/               # React + TypeScript UI, Cognito SRP client, Leaflet map, QR scanner/generator, i18n
    ├── amplify.yml        # AWS Amplify Hosting build spec
    └── .env.example       # Frontend environment template
```

---

## Run Locally (No AWS Account Needed)

1. **Start the local DynamoDB emulator** (Terminal 1):
   ```bash
   pip install "moto[server]"
   python -m moto.server -p 5001
   ```
2. **Start the local API** (Terminal 2 — auto-creates tables & seeds sample data via `backend/.env`):
   ```bash
   cd backend
   cp .env.example .env
   npm install
   npm run dev
   ```
3. **Start the frontend** (Terminal 3):
   ```bash
   cd frontend
   cp .env.example .env   # set VITE_DEMO_MODE=1 for local role switcher
   npm install
   npm run dev
   ```

### Run Tests
```bash
cd backend && npm run typecheck && npm test
cd frontend && npm run build
```

---

## Deploy to AWS

1. **Create the QR signing secret in SSM Parameter Store:**
   ```bash
   aws ssm put-parameter --name /warmth/qr-secret --type SecureString --value "$(openssl rand -hex 32)" --region <your-region>
   ```
2. **Build and deploy the backend with AWS SAM:**
   ```bash
   cd backend && npm ci && cd ..
   sam build
   sam deploy --stack-name warmth-app --region <your-region> --capabilities CAPABILITY_IAM --resolve-s3 --parameter-overrides AllowedOrigin=https://<your-frontend-domain>
   ```
3. **Configure Cognito users** in the deployed `UserPoolId` with attributes `custom:role` (`NGO_ADMIN` | `COLLECTION_CENTRE` | `SHELTER` | `VOLUNTEER`) and `custom:entityId` (for centre/shelter accounts).
4. **Build and deploy the frontend** to **AWS Amplify Hosting** (`frontend/amplify.yml`), setting `VITE_API_URL`, `VITE_COGNITO_USER_POOL_ID`, `VITE_COGNITO_CLIENT_ID`, and `VITE_DEMO_MODE=0` from the `sam deploy` outputs.

---

## API Routes (Cognito JWT Authorizer + Role Checks)

| Route | Roles | Purpose |
|---|---|---|
| `POST /donations` | `COLLECTION_CENTRE`*, `NGO_ADMIN` | Register donation bundle (idempotent by `bundleId`) |
| `GET /inventory` · `POST /inventory/{id}/adjust` | `COLLECTION_CENTRE`*, `NGO_ADMIN` | List stock / atomic non-negative adjustment |
| `POST /requests` · `PUT /requests/{id}` · `GET /requests` | `SHELTER`*, `NGO_ADMIN` | Manage shelter requests with optimistic concurrency |
| `GET /recommendations` | `NGO_ADMIN` | Explainable urgency & proximity matches |
| `POST /reservations` | `NGO_ADMIN` | Atomic stock reservation + request allocation + task |
| `GET /tasks[?mine=1 \| ?all=1]` · `POST /tasks/{id}/claim` | `VOLUNTEER`, `NGO_ADMIN` | List tasks / atomic claim (`409` on conflict) |
| `POST /tasks/{id}/cancel` · `POST /tasks/{id}/reroute` | `NGO_ADMIN` | Cancel unpicked task or reroute mid-route atomically |
| `GET /tasks/{id}/qr` | `VOLUNTEER` (own), `NGO_ADMIN` | Signed expiring 24h QR handoff token |
| `POST /tasks/{id}/pickup` · `/deliver` | `COLLECTION_CENTRE`* · `SHELTER`* | Scoped one-time QR verification |
| `GET /analytics` · `GET /audit?entityId=` | `NGO_ADMIN` | Live impact counts & append-only audit trail |
| `POST /entities` · `GET /entities` | `NGO_ADMIN` / all | Collection centres and shelters |

*\*Scoped to the user's own `custom:entityId`.*

---

## Attribution
Open source: React, Vite, Leaflet, OpenStreetMap tiles, Recharts, qrcode, jsQR, Zod, amazon-cognito-identity-js, AWS SDK v3, Vitest, moto. Weather signal: Open-Meteo.
