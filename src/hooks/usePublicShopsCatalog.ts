import { useEffect, useState } from 'react';
import { collection, onSnapshot, query } from 'firebase/firestore';
import { db } from '../lib/firebase';
import type { PublicShop } from '../types';

/** Loads the shared public shop catalog only after a screen that needs it opens. */
export function usePublicShopsCatalog(enabled: boolean): {
  publicShopsFull: PublicShop[];
  publicShopsLoaded: boolean;
} {
  const [publicShopsFull, setPublicShopsFull] = useState<PublicShop[]>([]);
  const [publicShopsLoaded, setPublicShopsLoaded] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    const q = query(collection(db, 'public_shops'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<PublicShop, 'id'>),
        })) as PublicShop[];
        setPublicShopsFull(list);
        setPublicShopsLoaded(true);
      },
      () => {
        setPublicShopsFull([]);
        setPublicShopsLoaded(true);
      },
    );
    return () => unsub();
  }, [enabled]);

  return { publicShopsFull, publicShopsLoaded };
}
