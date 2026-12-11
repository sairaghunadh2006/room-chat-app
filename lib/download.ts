"use client";

import { useCallback, useRef, useState } from "react";
import type { MediaInfo } from "./types";

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/wave": "wav",
  "audio/ogg": "ogg",
  "audio/webm": "webm",
  "audio/aac": "aac",
  "audio/flac": "flac",
};

const extensionFor = (mime: string) => EXTENSIONS[mime.split(";")[0].trim().toLowerCase()] ?? "bin";

/** Safe on every OS: no path separators, reserved characters or control characters; sane length. */
export function cleanFileName(name: string, fallback = "download") {
  let s = name.normalize("NFC").replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, "_").replace(/\s+/g, " ").trim();
  s = s.replace(/^[.\s]+|[.\s]+$/g, ""); // no leading dots (hidden files) or trailing dots/spaces (Windows)
  if (s.length > 120) {
    const dot = s.lastIndexOf(".");
    const ext = dot > 0 && s.length - dot <= 10 ? s.slice(dot) : "";
    s = s.slice(0, 120 - ext.length) + ext;
  }
  return s || fallback;
}

/** 2026-12-11 14:32:05 → "20261211-143205" (local time, so it matches the chat's timestamps). */
function stamp(ts: number) {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/**
 * The name a download is saved as: documents and audio files keep their original name;
 * photos/videos/voice notes/stickers get a clean "chat-photo-20261211-143205.jpg" style name.
 */
export function downloadName(media: Pick<MediaInfo, "kind" | "mime" | "name" | "voice">, ts: number) {
  if (media.name && (media.kind === "file" || (media.kind === "audio" && !media.voice))) {
    return cleanFileName(media.name, `chat-file-${stamp(ts)}`);
  }
  const label = media.kind === "image" ? "photo" : media.kind === "audio" ? "voice" : media.kind;
  return `chat-${label}-${stamp(ts)}.${extensionFor(media.mime)}`;
}

/**
 * Download through a Blob and a temporary <a download>, so the file is saved under our clean name
 * (instead of opening in a tab, or taking the server's name) and works the same for every type.
 */
export async function downloadFile(url: string, filename: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(res.status === 404 ? "This file is no longer available." : "Download failed.");
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = objectUrl;
  a.download = filename;
  a.rel = "noopener";
  a.style.display = "none";
  document.body.appendChild(a); // Firefox only follows links that are in the document
  a.click();
  a.remove();
  // Give the browser time to start writing the file before releasing it.
  setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
}

export type DownloadState = "idle" | "busy" | "failed";

/** Download with a busy state (large videos take a moment) and a failure state to show on the button. */
export function useDownload(url: string | null, filename: string) {
  const [state, setState] = useState<DownloadState>("idle");
  const busy = useRef(false);
  const start = useCallback(async () => {
    if (!url || busy.current) return;
    busy.current = true;
    setState("busy");
    try {
      await downloadFile(url, filename);
      setState("idle");
    } catch {
      setState("failed");
    } finally {
      busy.current = false;
    }
  }, [url, filename]);
  return { state, start };
}
