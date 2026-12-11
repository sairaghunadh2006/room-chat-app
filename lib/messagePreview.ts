import type { ChatEvent, ContactCard, MediaInfo, Poll } from "./types";

export function formatDuration(sec: number | null | undefined) {
  const s = Math.max(0, Math.round(sec ?? 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** One-line text for a message (reply quotes, composer reply bar). Mirrors previewText() in server/rooms.js. */
type Previewable = {
  text: string;
  media: MediaInfo | null;
  contact?: ContactCard | null;
  poll?: Poll | null;
  event?: ChatEvent | null;
};

export function previewText(m: Previewable) {
  if (m.contact) return `👤 ${m.contact.name}`;
  if (m.poll) return `📊 Poll: ${m.poll.question}`;
  if (m.event) return `📅 ${m.event.title}`;
  if (!m.media) return m.text;
  const { kind, viewOnce, duration, voice, name } = m.media;
  if (kind === "sticker") return "🏷️ Sticker";
  if (kind === "file") return `📄 ${name || "Document"}`;
  if (kind === "audio") return voice ? `🎤 Voice message (${formatDuration(duration)})` : `🎵 ${name || "Audio"}`;
  if (viewOnce) return "📷 View once photo";
  const label = kind === "video" ? "🎥 Video" : "📷 Photo";
  return m.text ? `${label.slice(0, 2)} ${m.text}` : label;
}

/** "1.4 MB", "820 KB" */
export function formatBytes(n: number) {
  if (n >= 1048576) return `${(n / 1048576).toFixed(n >= 10485760 ? 0 : 1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

export function fileExtension(name: string | null | undefined) {
  const m = /\.([a-z0-9]{1,8})$/i.exec(name ?? "");
  return m ? m[1].toUpperCase() : "FILE";
}
