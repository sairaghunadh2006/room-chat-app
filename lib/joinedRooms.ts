"use client";

import { useSyncExternalStore } from "react";
import type { RoomSummary } from "./types";

/**
 * Rooms this browser has created or joined, kept in localStorage under "joinedRooms" so the chat list
 * survives refreshes and browser restarts. Each entry caches the room's last summary (preview, time,
 * unread count) so the list shows instantly; the server's answer replaces it once connected.
 */
const KEY = "joinedRooms";
const MAX_ROOMS = 200;

/** Why a room can no longer be opened. */
export type GoneReason = "expired" | "deleted" | "kicked" | "gone" | "left";

export type JoinedRoom = {
  code: string;
  addedAt: number;
  summary: RoomSummary | null;
  gone: GoneReason | null;
};

const EMPTY: JoinedRoom[] = [];
let cache: { raw: string | null; list: JoinedRoom[] } = { raw: null, list: EMPTY };
const listeners = new Set<() => void>();

function isEntry(x: unknown): x is JoinedRoom {
  const e = x as JoinedRoom;
  return !!e && typeof e.code === "string" && /^[A-Z0-9]{6}$/.test(e.code);
}

export function readJoinedRooms(): JoinedRoom[] {
  if (typeof window === "undefined") return EMPTY;
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    return EMPTY;
  }
  if (raw === cache.raw) return cache.list;
  let list: JoinedRoom[] = EMPTY;
  try {
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) {
      list = parsed.filter(isEntry).map((e) => ({ code: e.code, addedAt: e.addedAt || 0, summary: e.summary ?? null, gone: e.gone ?? null }));
    }
  } catch {
    // corrupt value: start over
  }
  cache = { raw, list };
  return list;
}

function write(list: JoinedRoom[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX_ROOMS)));
  } catch {
    // storage full or blocked: the list just won't persist
  }
  listeners.forEach((l) => l());
}

/** Change the list with a function of the current one. */
export function updateJoinedRooms(fn: (list: JoinedRoom[]) => JoinedRoom[]) {
  write(fn(readJoinedRooms()));
}

/** Add a room (or refresh its entry). A room that was gone and is reachable again is revived. */
export function rememberRoom(code: string, summary?: RoomSummary | null) {
  updateJoinedRooms((list) => {
    const existing = list.find((r) => r.code === code);
    if (existing) {
      return list.map((r) => (r.code === code ? { ...r, summary: summary ?? r.summary, gone: null } : r));
    }
    return [{ code, addedAt: Date.now(), summary: summary ?? null, gone: null }, ...list];
  });
}

export function forgetRoom(code: string) {
  updateJoinedRooms((list) => list.filter((r) => r.code !== code));
}

export function patchRoom(code: string, fn: (r: JoinedRoom) => JoinedRoom) {
  updateJoinedRooms((list) => list.map((r) => (r.code === code ? fn(r) : r)));
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => e.key === KEY && listener();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** The list, live (this tab and others). */
export function useJoinedRooms(): JoinedRoom[] {
  return useSyncExternalStore(subscribe, readJoinedRooms, () => EMPTY);
}

/** Most recent activity first; rooms that are gone sink to the bottom. */
export function sortRooms(list: JoinedRoom[]) {
  const time = (r: JoinedRoom) => Math.max(r.summary?.last?.ts ?? 0, r.summary?.lastActivity ?? 0, r.addedAt);
  return [...list].sort((a, b) => Number(!!a.gone) - Number(!!b.gone) || time(b) - time(a));
}
