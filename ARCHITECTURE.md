# WARMTH architecture (backend core, Phases 3-4 built)
React/Vite (Amplify) -> API Gateway (Cognito JWT authorizer) -> Lambda (TS, Zod) -> DynamoDB. Logs: CloudWatch.

## Access patterns (no scans)
| # | Pattern | Key |
|---|---|---|
| 1 | Get inventory/delivery by id | table pk |
| 2 | Open tasks for volunteers | Deliveries GSI `byStatus` (status, expiresAt) |
| 3 | Expired OPEN reservations | same GSI, status=OPEN, expiresAt <= now |
| 4 | Stock by category | Inventory GSI `byCategory` (category, available) |
| 5 | Unmet requests by urgency | Requests GSI `byStatus` (status, urgencyRank) |
| 6 | Audit by entity | ActivityLogs pk=entityId, sk=timestamp |

## Consistency rules
- Reserve: one TransactWrite = inventory (available>=q) -> reserved, plus delivery Put (attribute_not_exists, idempotent).
- Claim: single conditional Update (status = OPEN). Losers get CONFLICT; same volunteer retry is idempotent.
- Expire: TransactWrite delivery OPEN->EXPIRED (expiresAt<=now) + inventory restore. Runs once even if called twice.
- Pickup/Delivery scan: role + state checked in a conditional transaction; HMAC token verified first.

## Status
Built + tested (vitest): matching engine; reserve/claim/expire/scan; Zod-validated Lambda router with backend role checks
(Cognito authorizer claims), idempotent reservations, audit writes, signed expiring QR tokens, scheduled sweeper.
Integration tests (`npm run test:integration`) run the real AWS SDK against a DynamoDB-compatible server (moto) — an emulator,
NOT AWS. Run again against DynamoDB Local or a real table before claiming AWS correctness.
Known gaps: SAM template unvalidated and never deployed (QR_SECRET injection must be fixed: read SSM at runtime);
no frontend; no handlers for centres/shelters/requests/recommendations/analytics/notifications(SNS); no seed script;
audit log is append-only but not hash-chained; no offline sync, weather, Hindi, emergency mode.

## Diagram
```mermaid
flowchart LR
  U[Browser: React + Vite, Leaflet, QR] -->|HTTPS + Cognito JWT| APIGW[API Gateway]
  APIGW --> L[Lambda: handler.ts router, Zod, role checks]
  L --> DDB[(DynamoDB: Inventory, Requests, Deliveries, Entities, ActivityLogs)]
  L --> SNS[SNS: new-task alerts]
  L --> SSM[SSM: QR signing secret]
  EB[EventBridge every 5 min] --> S[Lambda: sweeper] --> DDB
  L & S --> CW[CloudWatch Logs]
  AMP[Amplify Hosting] --> U
```
Allocation rule: a reservation moves stock available->reserved AND adds to the request's `allocated` in one transaction; delivery moves
allocated->available on the request. Recommendations treat `available + allocated` as covered, so the same need is never offered twice.
