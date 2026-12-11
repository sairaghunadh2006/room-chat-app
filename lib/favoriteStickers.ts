"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { idbRequest } from "./stickers";

/**
 * Favorite stickers: stickers someone sent in a chat that this browser saved to send again anywhere.
 *
 * The list lives in localStorage under "favoriteStickers" (synchronous to read, and other tabs hear about
 * changes through the "storage" event). The image bytes live in IndexedDB: a sticker can be up to 2 MB,
 * localStorage only holds ~5 MB in total, and the chat's media URLs stop working when a room expires.
 */
const LS_KEY = "favoriteStickers";
const STORE = "favorites";
export const MAX_FAVORITES = 100;

export type FavoriteSticker = {
  id: string;
  /** Fingerprint of the image bytes, so the same sticker isn't saved twice. */
  key: string;
  mime: string;
  addedAt: number;
  /** Chat media ids this sticker was saved from (to show a filled star on those bubbles). */
  sources: string[];
};
export type FavoriteStickerView = { id: string; url: string };

const EMPTY: FavoriteSticker[] = [];
let cache: { raw: string | null; list: FavoriteSticker[] } = { raw: null, list: EMPTY };

function isEntry(x: unknown): x is FavoriteSticker {
  const e = x as FavoriteSticker;
  return !!e && typeof e.id === "string" && typeof e.key === "string" && Array.isArray(e.sources);
}

/** The saved list, newest first. Returns the same array until it changes (for useSyncExternalStore). */
export function readFavorites(): FavoriteSticker[] {
  if (typeof window === "undefined") return EMPTY;
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(LS_KEY);
  } catch {
    return EMPTY;
  }
  if (raw === cache.raw) return cache.list;
  let list: FavoriteSticker[] = EMPTY;
  try {
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) list = parsed.filter(isEntry);
  } catch {
    // corrupt value: treat as empty
  }
  cache = { raw, list };
  return list;
}

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

function writeFavorites(list: FavoriteSticker[]) {
  localStorage.setItem(LS_KEY, JSON.stringify(list));
  notify();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => e.key === LS_KEY && listener();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** FNV-1a over the bytes. Works on plain-http LAN pages too (crypto.subtle needs a secure context). */
async function fingerprint(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193);
  }
  return `${blob.size}:${(h >>> 0).toString(36)}`;
}

export const favoriteForSource = (mediaId: string) => readFavorites().find((f) => f.sources.includes(mediaId)) ?? null;

/**
 * Save a sticker. "exists" if the same image is already a favorite (the chat message is linked to it).
 * Throws when Favorites is full or the browser has no room.
 */
export async function addFavorite(blob: Blob, sourceId?: string): Promise<"added" | "exists"> {
  const key = await fingerprint(blob);
  const list = readFavorites();
  const same = list.find((f) => f.key === key);
  if (same) {
    if (sourceId && !same.sources.includes(sourceId)) {
      writeFavorites(list.map((f) => (f === same ? { ...f, sources: [...f.sources, sourceId].slice(-20) } : f)));
    }
    return "exists";
  }
  if (list.length >= MAX_FAVORITES) throw new Error(`Favorites is full (${MAX_FAVORITES}). Remove some to add more.`);

  const id = `fav-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const mime = blob.type || "image/png";
  try {
    // Bytes first, then the list entry: another tab never sees an entry without its image.
    await idbRequest(STORE, "readwrite", (s) => s.put({ id, blob }));
    writeFavorites([{ id, key, mime, addedAt: Date.now(), sources: sourceId ? [sourceId] : [] }, ...readFavorites()]);
  } catch {
    idbRequest(STORE, "readwrite", (s) => s.delete(id)).catch(() => {});
    throw new Error("Couldn't save to Favorites: this browser's storage is unavailable or full.");
  }
  return "added";
}

export async function removeFavorite(id: string) {
  writeFavorites(readFavorites().filter((f) => f.id !== id));
  await idbRequest(STORE, "readwrite", (s) => s.delete(id)).catch(() => {});
}

export async function getFavorite(id: string): Promise<Blob | null> {
  const rec = await idbRequest<{ id: string; blob: Blob } | undefined>(
    STORE,
    "readonly",
    (s) => s.get(id) as IDBRequest<{ id: string; blob: Blob } | undefined>,
  );
  return rec?.blob ?? null;
}

/** The favorites list, live (this tab and others). */
export function useFavoriteList(): FavoriteSticker[] {
  return useSyncExternalStore(subscribe, readFavorites, () => EMPTY);
}

/** Whether the sticker in this chat message has been added to Favorites. */
export function useIsFavorite(mediaId: string | null | undefined): boolean {
  return useSyncExternalStore(
    subscribe,
    () => (mediaId ? readFavorites().some((f) => f.sources.includes(mediaId)) : false),
    () => false,
  );
}

/** Favorites with displayable object URLs (released when the list changes or on unmount). */
export function useFavoriteStickers(): FavoriteStickerView[] {
  const list = useFavoriteList();
  const [views, setViews] = useState<FavoriteStickerView[]>([]);
  useEffect(() => {
    let cancelled = false;
    const urls: string[] = [];
    (async () => {
      const next: FavoriteStickerView[] = [];
      const missing: string[] = [];
      for (const f of list) {
        let blob: Blob | null;
        try {
          blob = await getFavorite(f.id);
        } catch {
          continue; // storage unavailable right now: hide it, but don't forget it
        }
        if (!blob) {
          missing.push(f.id);
          continue;
        }
        const url = URL.createObjectURL(blob);
        urls.push(url);
        next.push({ id: f.id, url });
      }
      if (cancelled) return urls.forEach((u) => URL.revokeObjectURL(u));
      setViews(next);
      // Image storage was cleared (e.g. site data wiped): drop entries that lost their picture.
      if (missing.length) writeFavorites(readFavorites().filter((f) => !missing.includes(f.id)));
    })();
    return () => {
      cancelled = true;
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [list]);
  return views;
}
