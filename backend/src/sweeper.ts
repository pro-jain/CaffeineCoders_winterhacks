import { QueryCommand } from '@aws-sdk/lib-dynamodb';
import { Db, T, expire } from './tasks.js';
import { makeDb } from './handler.js';
/** Scheduled (EventBridge) — finds expired OPEN reservations via GSI (no scan) and restores stock. */
export async function sweep(db: Db, now = Date.now()) {
  const { Items = [] } = await db.send(new QueryCommand({ TableName: T.del, IndexName: 'byStatus',
    KeyConditionExpression: '#s = :open AND expiresAt <= :t', ExpressionAttributeNames: { '#s': 'status' },
    ExpressionAttributeValues: { ':open': 'OPEN', ':t': now }, Limit: 100 }));
  let restored = 0;
  for (const i of Items) if ((await expire(db, i.pk, i.inventoryId, i.qty, now, i.requestId)).ok) restored++;
  console.log(JSON.stringify({ level: 'info', msg: 'sweep', found: Items.length, restored }));
  return { found: Items.length, restored };
}
export const handler = () => sweep(makeDb());
