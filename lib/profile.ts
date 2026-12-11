"use client";

import options from "./profile-options.json";
import type { Profile } from "./types";

export const EMOJIS: string[] = options.emojis;
export const COLORS: string[] = options.colors;

const PROFILE_KEY = "roomchat:profile";
// Identity for this browser: survives refreshes, restarts and other tabs, so you stay a member
// (and host) of your rooms and can come back to them. Same person in every tab, like WhatsApp Web.
const ID_KEY = "roomchat:uid";

// getRandomValues works on plain-http LAN addresses too (randomUUID needs a secure context).
export function randomId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function getUserId(): string {
  let id = localStorage.getItem(ID_KEY);
  if (!id) {
    // Older versions kept the id per tab: adopt it so this tab keeps its rooms (and host role).
    id = sessionStorage.getItem(ID_KEY) || randomId();
    localStorage.setItem(ID_KEY, id);
  }
  return id;
}

export type SavedProfile = Omit<Profile, "id">;

export function loadProfile(): SavedProfile | null {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (typeof p?.name !== "string") return null;
    return {
      name: p.name,
      emoji: EMOJIS.includes(p.emoji) ? p.emoji : EMOJIS[0],
      color: COLORS.includes(p.color) ? p.color : COLORS[0],
    };
  } catch {
    return null;
  }
}

export function saveProfile(p: SavedProfile) {
  localStorage.setItem(PROFILE_KEY, JSON.stringify(p));
}

export function toProfile(p: SavedProfile): Profile {
  return { id: getUserId(), ...p, name: p.name.trim() };
}

export function randomPick<T>(list: T[]): T {
  return list[Math.floor(Math.random() * list.length)];
}
