// Illustrative prototype records. Names and coordinates are sample data, not verified partner facilities.
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand, DeleteCommand } from '@aws-sdk/lib-dynamodb';
import { createTables } from '../src/schema.js';
const raw = new DynamoDBClient({ ...(process.env.DYNAMO_ENDPOINT ? { endpoint: process.env.DYNAMO_ENDPOINT } : {}) });
const db = DynamoDBDocumentClient.from(raw);
const inv = (n: number, category: string, centreId: string, available: number, lat: number, lng: number) =>
  ({ pk: `INV-${n}`, category, centreId, available, initialQuantity: available, reserved: 0, pickedUp: 0, delivered: 0, condition: 'GOOD', lat, lng });
const req = (n: number, shelterId: string, category: string, required: number, available: number, urgency: string, people: number, lat: number, lng: number) =>
  ({ pk: `00000000-0000-4000-8000-00000000000${n}`, status: 'OPEN', shelterId, category, required, available, urgency, peopleSupported: people,
     urgencyRank: ({ CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 } as any)[urgency], lat, lng, allocated: 0, createdAt: Date.now() });
const ent = (type: string, id: string, name: string, lat: number, lng: number) => ({ pk: `${type}#${id}`, type, id, name: name, city: 'Ahmedabad (sample location)', lat, lng });
const data = {
  Entities: [ent('CENTRE', 'Centre-North', 'North Community Collection Point', 23.07, 72.58), ent('CENTRE', 'Centre-West', 'West Community Collection Point', 23.03, 72.50), ent('CENTRE', 'Centre-East', 'East Community Collection Point', 23.02, 72.64),
    ent('SHELTER', 'Shelter-A', 'Hope Shelter Home', 23.05, 72.60), ent('SHELTER', 'Shelter-B', 'Community Care Home', 23.01, 72.55), ent('SHELTER', 'Shelter-C', 'Sunrise Shelter Home', 23.10, 72.62)],
  Inventory: [inv(1, 'BLANKET', 'Centre-North', 120, 23.07, 72.58), inv(2, 'JACKET', 'Centre-North', 40, 23.07, 72.58),
    inv(3, 'BLANKET', 'Centre-West', 60, 23.03, 72.50), inv(4, 'SWEATER', 'Centre-West', 80, 23.03, 72.50), inv(5, 'JACKET', 'Centre-East', 25, 23.02, 72.64)],
  Requests: [req(1, 'Shelter-A', 'BLANKET', 100, 10, 'CRITICAL', 90, 23.05, 72.60), req(2, 'Shelter-B', 'JACKET', 50, 5, 'HIGH', 45, 23.01, 72.55),
    req(3, 'Shelter-C', 'SWEATER', 70, 30, 'MEDIUM', 60, 23.10, 72.62), req(4, 'Shelter-A', 'JACKET', 30, 0, 'HIGH', 90, 23.05, 72.60)],
};
(async () => {
  if (process.argv.includes('--create-tables')) await createTables(raw);   // local emulators only
  // Remove records created by the earlier naming scheme so old and refreshed sample locations do not appear together.
  for (const id of ['CENTRE#DEMO-Centre-North','CENTRE#DEMO-Centre-West','CENTRE#DEMO-Centre-East','SHELTER#DEMO-Shelter-A','SHELTER#DEMO-Shelter-B','SHELTER#DEMO-Shelter-C']) await db.send(new DeleteCommand({ TableName: 'Entities', Key: { pk: id } }));
  for (let n = 1; n <= 5; n++) await db.send(new DeleteCommand({ TableName: 'Inventory', Key: { pk: `INV-DEMO-${n}` } }));
  for (const [table, items] of Object.entries(data)) for (const Item of items) await db.send(new PutCommand({ TableName: table, Item }));  // overwrite = repeatable
  console.log('Loaded sample network records:', Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v.length])));
})();
