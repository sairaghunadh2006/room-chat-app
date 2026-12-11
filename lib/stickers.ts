"use client";

import { useEffect, useState } from "react";

/** "My Stickers": sticker images saved in this browser (IndexedDB; images are too big for localStorage). */
const DB_NAME = "roomchat";
const DB_VERSION = 2; // v2 added "favorites" (see favoriteStickers.ts)
const STORE = "stickers";
const STORES = ["stickers", "favorites"];
export const MAX_STICKERS = 60;

type StoredSticker = { id: string; blob: Blob; createdAt: number };
export type MySticker = { id: string; url: string };

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        for (const name of STORES) {
          if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name, { keyPath: "id" });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        // A newer version opened in another tab: step aside so its upgrade can run.
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        reject(req.error ?? new Error("Couldn't open sticker storage."));
      };
    });
  }
  return dbPromise;
}

/** One request against an object store of the app's IndexedDB database. */
export function idbRequest<T>(store: string, mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const req = fn(db.transaction(store, mode).objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

const run = <T,>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>) => idbRequest(STORE, mode, fn);

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export async function listStickers(): Promise<StoredSticker[]> {
  const all = await run<StoredSticker[]>("readonly", (s) => s.getAll() as IDBRequest<StoredSticker[]>);
  return all.sort((a, b) => b.createdAt - a.createdAt); // newest first
}

export async function getSticker(id: string): Promise<Blob | null> {
  const rec = await run<StoredSticker | undefined>("readonly", (s) => s.get(id) as IDBRequest<StoredSticker | undefined>);
  return rec?.blob ?? null;
}

export async function addSticker(blob: Blob): Promise<string> {
  const existing = await listStickers();
  // Keep the collection bounded: drop the oldest beyond the limit.
  for (const old of existing.slice(MAX_STICKERS - 1)) await run("readwrite", (s) => s.delete(old.id));
  const id = `stk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  await run("readwrite", (s) => s.put({ id, blob, createdAt: Date.now() } satisfies StoredSticker));
  notify();
  return id;
}

export async function removeSticker(id: string) {
  await run("readwrite", (s) => s.delete(id));
  notify();
}

/** Saved stickers with object URLs (kept in sync across components, released on change/unmount). */
export function useMyStickers(): MySticker[] {
  const [stickers, setStickers] = useState<MySticker[]>([]);
  useEffect(() => {
    let urls: string[] = [];
    let cancelled = false;
    const load = async () => {
      try {
        const list = await listStickers();
        if (cancelled) return;
        const next = list.map((s) => ({ id: s.id, url: URL.createObjectURL(s.blob) }));
        urls.forEach((u) => URL.revokeObjectURL(u));
        urls = next.map((s) => s.url);
        setStickers(next);
      } catch {
        // IndexedDB unavailable (e.g. some private modes): no saved stickers.
      }
    };
    load();
    listeners.add(load);
    return () => {
      cancelled = true;
      listeners.delete(load);
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);
  return stickers;
}
