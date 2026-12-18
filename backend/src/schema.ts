import { DynamoDBClient, CreateTableCommand } from '@aws-sdk/client-dynamodb';
const S = 'S' as const, N = 'N' as const, H = 'HASH' as const, R = 'RANGE' as const;
const gsi = (name: string, h: string, r: string) => ({ IndexName: name, KeySchema: [{ AttributeName: h, KeyType: H }, { AttributeName: r, KeyType: R }], Projection: { ProjectionType: 'ALL' as const } });
/** Mirrors template.yaml; used for local emulators and tests only (AWS uses the SAM template). */
export const TABLES = [
  { TableName: 'Inventory', KeySchema: [{ AttributeName: 'pk', KeyType: H }], AttributeDefinitions: [{ AttributeName: 'pk', AttributeType: S }, { AttributeName: 'category', AttributeType: S }, { AttributeName: 'available', AttributeType: N }], GlobalSecondaryIndexes: [gsi('byCategory', 'category', 'available')] },
  { TableName: 'Entities', KeySchema: [{ AttributeName: 'pk', KeyType: H }], AttributeDefinitions: [{ AttributeName: 'pk', AttributeType: S }, { AttributeName: 'type', AttributeType: S }, { AttributeName: 'name', AttributeType: S }], GlobalSecondaryIndexes: [gsi('byType', 'type', 'name')] },
  { TableName: 'Requests', KeySchema: [{ AttributeName: 'pk', KeyType: H }], AttributeDefinitions: [{ AttributeName: 'pk', AttributeType: S }, { AttributeName: 'status', AttributeType: S }, { AttributeName: 'urgencyRank', AttributeType: N }], GlobalSecondaryIndexes: [gsi('byStatus', 'status', 'urgencyRank')] },
  { TableName: 'Deliveries', KeySchema: [{ AttributeName: 'pk', KeyType: H }], AttributeDefinitions: [{ AttributeName: 'pk', AttributeType: S }, { AttributeName: 'status', AttributeType: S }, { AttributeName: 'expiresAt', AttributeType: N }], GlobalSecondaryIndexes: [gsi('byStatus', 'status', 'expiresAt')] },
  { TableName: 'ActivityLogs', KeySchema: [{ AttributeName: 'pk', KeyType: H }, { AttributeName: 'sk', KeyType: R }], AttributeDefinitions: [{ AttributeName: 'pk', AttributeType: S }, { AttributeName: 'sk', AttributeType: S }] },
];
export async function createTables(raw: DynamoDBClient) {
  for (const t of TABLES) try { await raw.send(new CreateTableCommand({ ...t, BillingMode: 'PAY_PER_REQUEST' })); }
  catch (e: any) { if (e?.name !== 'ResourceInUseException') throw e; }
}
