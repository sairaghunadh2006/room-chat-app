"use client";

import chatConfig from "./chat-config.json";
import { request } from "./socket";
import type { MediaKind } from "./types";

export const MEDIA_LIMITS: Record<MediaKind, number> = chatConfig.mediaLimits;
export const MAX_VOICE_SECONDS: number = chatConfig.maxVoiceSeconds;

const ACCEPTED: Record<string, MediaKind> = {
  "image/jpeg": "image",
  "image/png": "image",
  "image/gif": "image",
  "image/webp": "image",
  "video/mp4": "video",
  "video/webm": "video",
  "video/quicktime": "video",
};
export const ATTACH_ACCEPT = Object.keys(ACCEPTED).join(",");

export const DOCUMENT_EXTENSIONS: string[] = chatConfig.documentExtensions;
export const DOCUMENT_ACCEPT = DOCUMENT_EXTENSIONS.map((e) => `.${e}`).join(",");

const AUDIO_TYPES: Record<string, string> = {
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  aac: "audio/aac",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  weba: "audio/webm",
};
export const AUDIO_ACCEPT = [...Object.keys(AUDIO_TYPES).map((e) => `.${e}`), "audio/*"].join(",");

function ext(name: string) {
  const m = /\.([a-z0-9]{1,8})$/i.exec(name);
  return m ? m[1].toLowerCase() : "";
}

export function checkDocument(file: File): string | null {
  if (!DOCUMENT_EXTENSIONS.includes(ext(file.name))) {
    return `${file.name}: that file type can't be shared. Allowed: ${DOCUMENT_EXTENSIONS.join(", ")}.`;
  }
  if (file.size === 0) return `${file.name} is empty.`;
  if (file.size > MEDIA_LIMITS.file) return `${file.name} is too large (max ${Math.round(MEDIA_LIMITS.file / 1048576)} MB).`;
  return null;
}

/** Audio files: browsers report odd or empty types (e.g. audio/x-m4a), so normalize by extension. */
export function checkAudioFile(file: File): { mime: string } | { error: string } {
  const mime = AUDIO_TYPES[ext(file.name)] ?? (file.type.startsWith("audio/") ? file.type : "");
  if (!mime) return { error: "Choose an MP3, WAV, M4A, AAC or OGG audio file." };
  if (file.size > MEDIA_LIMITS.audio) return { error: `That audio file is too large (max ${Math.round(MEDIA_LIMITS.audio / 1048576)} MB).` };
  return { mime };
}

/** Returns the kind for a picked file, or an error message. */
export function checkAttachment(file: File): { kind: MediaKind } | { error: string } {
  const kind = ACCEPTED[file.type];
  if (!kind) return { error: "Only photos (JPG, PNG, GIF, WebP) and videos (MP4, WebM, MOV) can be sent." };
  if (file.size > MEDIA_LIMITS[kind]) {
    return { error: `That ${kind === "image" ? "photo" : "video"} is too large (max ${Math.round(MEDIA_LIMITS[kind] / 1048576)} MB).` };
  }
  return { kind };
}

export type MediaMeta = { width?: number; height?: number; duration?: number; waveform?: number[] };

/** Read dimensions (and duration for video) so bubbles can reserve space before the file loads. */
export function probeMedia(url: string, kind: MediaKind): Promise<MediaMeta> {
  return new Promise((resolve) => {
    const done = (meta: MediaMeta) => resolve(meta);
    if (kind === "image") {
      const img = new Image();
      img.onload = () => done({ width: img.naturalWidth, height: img.naturalHeight });
      img.onerror = () => done({});
      img.src = url;
    } else if (kind === "video") {
      const v = document.createElement("video");
      v.preload = "metadata";
      v.muted = true;
      v.onloadedmetadata = () =>
        done({
          width: v.videoWidth || undefined,
          height: v.videoHeight || undefined,
          duration: Number.isFinite(v.duration) ? v.duration : undefined,
        });
      v.onerror = () => done({});
      v.src = url;
    } else if (kind === "audio") {
      const a = document.createElement("audio");
      a.preload = "metadata";
      a.onloadedmetadata = () => done({ duration: Number.isFinite(a.duration) ? a.duration : undefined });
      a.onerror = () => done({});
      a.src = url;
    } else {
      done({});
    }
    setTimeout(() => done({}), 4000);
  });
}

/** Upload: get a one-time ticket over the socket, then POST the bytes with progress. Returns the media id. */
export type UploadOptions = {
  viewOnce?: boolean;
  /** "file" for documents, "sticker" for stickers; omitted for photos/videos/audio. */
  kind?: "file" | "sticker";
  /** Original file name (documents and audio files). */
  name?: string;
  /** The room it's for (one connection is in many rooms). */
  code?: string;
};

export async function uploadMedia(
  blob: Blob,
  mime: string,
  options: UploadOptions,
  onProgress: (fraction: number) => void,
): Promise<string> {
  const t = await request<{ ticket: string }>("media:ticket", {
    code: options.code,
    mime,
    size: blob.size,
    viewOnce: Boolean(options.viewOnce),
    kind: options.kind,
    name: options.name,
  });
  if (!t.ok) throw new Error(t.error);
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/media?ticket=${encodeURIComponent(t.ticket)}`);
    xhr.setRequestHeader("Content-Type", mime || "application/octet-stream");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      let body: { id?: string; error?: string } = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        // non-JSON error
      }
      if (xhr.status === 200 && body.id) resolve(body.id);
      else reject(new Error(body.error || `Upload failed (${xhr.status}).`));
    };
    xhr.onerror = () => reject(new Error("Upload failed. Check your connection."));
    xhr.send(blob);
  });
}

export function mediaUrl(id: string) {
  return `/api/media/${id}`;
}
