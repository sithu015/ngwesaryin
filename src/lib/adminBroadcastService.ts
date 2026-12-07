import { useEffect, useState } from 'react';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type { AdminSystemMessage, AdminMessageType } from '../types';

export const DISMISSED_BROADCASTS_KEY = 'ngwe_dismissed_broadcasts';
export const SYSTEM_MESSAGES_UPDATED_EVENT = 'ngwe:system-messages-updated';
export const DISMISSED_BROADCASTS_UPDATED_EVENT = 'ngwe:dismissed-broadcasts-updated';

let cachedMessages: AdminSystemMessage[] = [];
let activeUnsub: (() => void) | null = null;
const listeners = new Set<(msgs: AdminSystemMessage[]) => void>();

function ensureSubscribed(): void {
  if (activeUnsub || typeof window === 'undefined') return;
  try {
    import('./dbEngine')
      .then(async ({ isPostgresEngine }) => {
        if (!isPostgresEngine()) return false;
        const { apiRequest } = await import('./postgresApiClient');
        const res = await apiRequest<{ messages: AdminSystemMessage[] }>('/public/system-messages', { skipAuth: true });
        cachedMessages = Array.isArray(res.messages) ? res.messages : [];
        listeners.forEach((cb) => cb(cachedMessages));
        return true;
      })
      .then((handled) => {
        if (handled) return;
        const q = query(collection(db, 'systemMessages'), where('isActive', '==', true));
        activeUnsub = onSnapshot(
          q,
          (snapshot) => {
            const msgs: AdminSystemMessage[] = [];
            snapshot.forEach((docSnap) => {
              const data = docSnap.data();
              msgs.push({
                id: docSnap.id,
                title: data.title || '',
                content: data.content || '',
                type: (data.type || 'announcement') as AdminMessageType,
                isMarquee: !!data.isMarquee,
                isActive: !!data.isActive,
                createdAt: data.createdAt || new Date().toISOString(),
                updatedAt: data.updatedAt,
                authorEmail: data.authorEmail,
              });
            });
            msgs.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
            cachedMessages = msgs;
            listeners.forEach((cb) => cb(cachedMessages));
          },
          (err) => {
            handleFirestoreError(err, OperationType.LIST, 'systemMessages');
          },
        );
      })
      .catch(() => {});
  } catch (err) {
    console.error('System messages listener init error:', err);
  }
}

export function subscribeActiveSystemMessages(cb: (msgs: AdminSystemMessage[]) => void): () => void {
  listeners.add(cb);
  cb(cachedMessages);
  ensureSubscribed();
  return () => {
    listeners.delete(cb);
    if (listeners.size === 0 && activeUnsub) {
      activeUnsub();
      activeUnsub = null;
    }
  };
}

export function useActiveSystemMessages(): AdminSystemMessage[] {
  const [messages, setMessages] = useState<AdminSystemMessage[]>(() => cachedMessages);
  useEffect(() => {
    return subscribeActiveSystemMessages(setMessages);
  }, []);
  return messages;
}

export function readDismissedBroadcastIds(): string[] {
  try {
    if (typeof window === 'undefined') return [];
    const localRaw = window.localStorage?.getItem(DISMISSED_BROADCASTS_KEY);
    const parsedLocal: string[] = localRaw ? JSON.parse(localRaw) : [];
    const sessionRaw = window.sessionStorage?.getItem(DISMISSED_BROADCASTS_KEY);
    if (sessionRaw) {
      const parsedSession: string[] = JSON.parse(sessionRaw);
      if (Array.isArray(parsedSession) && parsedSession.length > 0) {
        const merged = Array.from(new Set([...parsedLocal, ...parsedSession])).slice(-100);
        window.localStorage?.setItem(DISMISSED_BROADCASTS_KEY, JSON.stringify(merged));
        window.sessionStorage.removeItem(DISMISSED_BROADCASTS_KEY);
        return merged;
      }
    }
    return Array.isArray(parsedLocal) ? parsedLocal : [];
  } catch {
    return [];
  }
}

export function writeDismissBroadcastId(id: string): string[] {
  const prev = readDismissedBroadcastIds();
  if (prev.includes(id)) return prev;
  const updated = [...prev, id].slice(-100);
  try {
    window.localStorage?.setItem(DISMISSED_BROADCASTS_KEY, JSON.stringify(updated));
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new Event(DISMISSED_BROADCASTS_UPDATED_EVENT));
    }
  } catch {
    // ignore
  }
  return updated;
}
