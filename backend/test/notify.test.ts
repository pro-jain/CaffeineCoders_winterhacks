import { describe, it, expect } from 'vitest';
import { notify } from '../src/notify';
describe('notifications', () => {
  it('sends when configured', async () => { let got = ''; expect(await notify('s', 'm', async (_t, _s, m) => { got = m; }, 'arn:topic')).toBe(true); expect(got).toBe('m'); });
  it('failure is swallowed and reported as false', async () => { expect(await notify('s', 'm', async () => { throw new Error('sns down'); }, 'arn:topic')).toBe(false); });
  it('is a no-op without a topic', async () => { expect(await notify('s', 'm', async () => { throw new Error('should not run'); }, undefined)).toBe(false); });
});
