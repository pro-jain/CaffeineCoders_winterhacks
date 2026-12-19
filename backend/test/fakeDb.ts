// In-memory DynamoDB stand-in implementing ONLY the condition/update grammar used in src/tasks.ts.
// JS is single-threaded, so check+apply in one tick gives the same atomicity as DynamoDB item writes.
type Item = Record<string, any>;
export class FakeDb {
  items = new Map<string, Item>();
  seed(table: string, item: Item) { this.items.set(`${table}|${item.pk}`, { ...item }); }
  get(table: string, pk: string) { return this.items.get(`${table}|${pk}`); }
  private ok(cur: Item | undefined, cond: string | undefined, vals: any, names: any = {}) {
    if (!cond) return true;
    if (cond.includes('attribute_not_exists')) return !cur;
    if (!cur) return false;
    return cond.split(' AND ').every(c => {
      const [, l, op, r] = c.trim().match(/^(\S+) (=|>=|<=) (:\w+)$/)!;
      const a = cur[names[l] ?? l], b = vals[r];
      return op === '=' ? a === b : op === '>=' ? a >= b : a <= b;
    });
  }
  private apply(cur: Item = {}, expr: string, vals: any, names: any = {}) {
    const out = { ...cur };
    const [setPart, remPart] = expr.split(/\s+REMOVE\s+/);
    setPart.replace(/^SET /, '').split(',').forEach(p => {
      const [l, r] = p.split('=').map(s => s.trim()); const m = r.match(/^(\S+) ([+-]) (:\w+)$/);
      out[names[l] ?? l] = m ? (m[2] === '+' ? out[names[m[1]] ?? m[1]] + vals[m[3]] : out[names[m[1]] ?? m[1]] - vals[m[3]]) : vals[r];
    });
    if (remPart) remPart.split(',').forEach(f => { delete out[names[f.trim()] ?? f.trim()]; });
    return out;
  }
  async send(cmd: any) {
    await Promise.resolve();
    const n = cmd.constructor.name, i = cmd.input;
    const err = (name: string, extra: any = {}) => Object.assign(new Error(name), { name, ...extra });
    if (n === 'GetCommand') return { Item: this.get(i.TableName, i.Key.pk) };
    if (n === 'UpdateCommand') {
      const k = `${i.TableName}|${i.Key.pk}`, cur = this.items.get(k);
      if (!this.ok(cur, i.ConditionExpression, i.ExpressionAttributeValues, i.ExpressionAttributeNames)) throw err('ConditionalCheckFailedException');
      this.items.set(k, this.apply(cur ?? { pk: i.Key.pk }, i.UpdateExpression, i.ExpressionAttributeValues, i.ExpressionAttributeNames)); return {};
    }
    if (n === 'TransactWriteCommand') {
      const ops = i.TransactItems.map((t: any) => t.Update ?? t.Put ?? t.ConditionCheck);
      const reasons = ops.map((o: any) => {
        const pk = o.Key?.pk ?? o.Item?.pk;
        return { Code: this.ok(this.items.get(`${o.TableName}|${pk}`), o.ConditionExpression, o.ExpressionAttributeValues, o.ExpressionAttributeNames) ? 'None' : 'ConditionalCheckFailed' };
      });
      if (reasons.some((r: any) => r.Code !== 'None')) throw err('TransactionCanceledException', { CancellationReasons: reasons });
      for (const t of i.TransactItems) {
        if (t.Put) this.items.set(`${t.Put.TableName}|${t.Put.Item.pk}`, { ...t.Put.Item });
        else if (t.Update) { const u = t.Update, k = `${u.TableName}|${u.Key.pk}`;
          this.items.set(k, this.apply(this.items.get(k), u.UpdateExpression, u.ExpressionAttributeValues, u.ExpressionAttributeNames)); }
      }
      return {};
    }
    throw new Error('unsupported ' + n);
  }
}
