import { describe, expect, it } from 'vitest';
import {
  drainMenuUpdateQueue,
  enqueueMenuUpdate,
  loadMenuUpdateQueue,
} from '../menuUpdateQueue';

function memStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

describe('menu update retry queue (v7.8.8)', () => {
  it('persists a failed public menu write and latest per shop wins', () => {
    const s = memStorage();
    enqueueMenuUpdate({ shopId: 'boc', shopName: 'BOC', items: [{ price: 3585 }] }, s);
    enqueueMenuUpdate({ shopId: 'boc', shopName: 'BOC', items: [{ price: 3600 }] }, s);
    const q = loadMenuUpdateQueue(s);
    expect(q).toHaveLength(1);
    expect(q[0].items).toEqual([{ price: 3600 }]);
  });

  it('drain removes confirmed writes and keeps failures queued', async () => {
    const s = memStorage();
    enqueueMenuUpdate({ shopId: 'a', shopName: 'A', items: [] }, s);
    enqueueMenuUpdate({ shopId: 'b', shopName: 'B', items: [] }, s);
    const res = await drainMenuUpdateQueue(async (id) => id === 'a', s);
    expect(res.applied).toEqual(['A']);
    expect(loadMenuUpdateQueue(s).map((e) => e.shopId)).toEqual(['b']);
  });

  it('corrupt storage reads as empty, never throws', () => {
    const s = memStorage();
    s.setItem('ngwesaryin:menu-update-queue:v1', '{bad json');
    expect(loadMenuUpdateQueue(s)).toEqual([]);
  });
});
