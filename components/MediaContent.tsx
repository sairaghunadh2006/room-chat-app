"use client";

import { Play } from "lucide-react";
import VoicePlayer from "./VoicePlayer";
import { AudioFilePlayer, FileCard } from "./FileBubbles";
import DownloadButton from "./DownloadButton";
import { mediaUrl } from "@/lib/media";
import { downloadName } from "@/lib/download";
import type { UserMessage } from "@/lib/types";

export type ViewOnceAccess = "can-open" | "opened" | "unavailable";

type Props = {
  m: UserMessage;
  mine: boolean;
  /** Recipient's view-once state (ignored for the sender). */
  viewOnceAccess: ViewOnceAccess;
  openedByNames: string[];
  /** Opens the lightbox; `filename` is what its download button saves the photo as. */
  onOpenImage: (url: string, filename: string) => void;
  onOpenViewOnce: (m: UserMessage) => void;
};

/** Photo/video bubbles are at most 330px wide with 4px padding, so the media itself tops out at 322px. */
const MAX_W = 322;
const MAX_H = 360;
const MIN_W = 160;

/**
 * Fixed pixel size for a photo/video (not a percentage), so the shrink-to-fit bubble hugs it exactly and
 * nothing jumps while it loads. Tall pictures get narrower instead of being cropped hard by the 360px cap.
 */
function fitBox(width: number | null, height: number | null) {
  const w0 = width && height ? width : 4;
  const h0 = width && height ? height : 3;
  const w = Math.round(Math.max(MIN_W, Math.min(MAX_W, MAX_H * (w0 / h0))));
  return { w0, h0, style: { width: `${w}px` } };
}

export function ViewOnceIcon({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 border-dashed border-current text-[11px] font-bold ${className}`}
    >
      1
    </span>
  );
}

function UploadOverlay({ progress }: { progress: number }) {
  const r = 18;
  const c = 2 * Math.PI * r;
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-black/45">
      <svg width="52" height="52" viewBox="0 0 48 48" className="-rotate-90" aria-label={`Uploading ${Math.round(progress * 100)}%`}>
        <circle cx="24" cy="24" r={r} stroke="rgba(255,255,255,0.3)" strokeWidth="4" fill="none" />
        <circle
          cx="24"
          cy="24"
          r={r}
          stroke="white"
          strokeWidth="4"
          fill="none"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - progress)}
          className="transition-[stroke-dashoffset] duration-200"
        />
      </svg>
      <span className="absolute text-[11px] font-semibold text-white">{Math.round(progress * 100)}%</span>
    </div>
  );
}

export default function MediaContent({ m, mine, viewOnceAccess, openedByNames, onOpenImage, onOpenViewOnce }: Props) {
  const media = m.media!;
  const uploading = m.status === "pending" && media.progress !== undefined && media.progress < 1;
  const url = media.localUrl ?? (media.id ? mediaUrl(media.id) : "");

  // ----- View once -----
  if (media.viewOnce) {
    if (mine) {
      const status = m.status
        ? m.status === "failed"
          ? "Not sent"
          : "Sending…"
        : openedByNames.length
          ? `Opened by ${openedByNames.join(", ")}`
          : "Not opened yet";
      return (
        <div className="flex min-w-[12rem] items-center gap-3 py-1 pr-2 text-fg">
          <ViewOnceIcon className="text-mint-dark dark:text-mint" />
          <div className="min-w-0">
            <div className="text-[15px] font-medium">Photo</div>
            <div className="truncate text-xs text-muted">{status}</div>
          </div>
        </div>
      );
    }
    if (viewOnceAccess === "can-open") {
      return (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenViewOnce(m);
          }}
          className="flex min-w-[12rem] items-center gap-3 rounded-md py-1 pr-2 text-left text-fg transition hover:opacity-80"
        >
          <ViewOnceIcon className="text-mint-dark dark:text-mint" />
          <div>
            <div className="text-[15px] font-medium">Photo</div>
            <div className="text-xs text-muted">Tap to view once</div>
          </div>
        </button>
      );
    }
    return (
      <div className="flex min-w-[12rem] items-center gap-3 py-1 pr-2 text-muted">
        <ViewOnceIcon />
        <div>
          <div className="text-[15px] font-medium">{viewOnceAccess === "opened" ? "Opened" : "Photo"}</div>
          <div className="text-xs">{viewOnceAccess === "opened" ? "View once photo" : "Not available"}</div>
        </div>
      </div>
    );
  }

  // Downloads: only once the server has the file. View-once media never gets here (handled above).
  const filename = downloadName(media, m.ts);
  const canDownload = !m.status && Boolean(media.id) && !media.expired;
  const downloadClass = "absolute top-1.5 right-1.5 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-black/45 text-white shadow-sm backdrop-blur-sm transition hover:bg-black/65 disabled:opacity-100 opacity-0 group-hover/media:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100";

  // ----- Document -----
  if (media.kind === "file") {
    return <FileCard media={media} url={url} filename={filename} uploading={uploading} pending={m.status === "pending"} />;
  }

  // ----- Sticker: no bubble, just the picture -----
  if (media.kind === "sticker") {
    return (
      <div className="relative h-36 w-36 sm:h-40 sm:w-40">
        {/* eslint-disable-next-line @next/next/no-img-element -- user sticker from our own API / object URL */}
        <img src={url} alt="Sticker" className="h-full w-full object-contain drop-shadow-md" draggable={false} loading="lazy" />
        {uploading && (
          <div className="absolute inset-0 overflow-hidden rounded-2xl">
            <UploadOverlay progress={media.progress ?? 0} />
          </div>
        )}
      </div>
    );
  }

  // ----- Audio file (uploaded mp3/wav/m4a…) -----
  if (media.kind === "audio" && !media.voice) {
    return <AudioFilePlayer media={media} url={url} filename={filename} uploading={uploading} pending={m.status === "pending"} />;
  }

  // ----- Voice note -----
  if (media.kind === "audio") {
    return (
      <VoicePlayer
        src={url}
        duration={media.duration ?? 0}
        waveform={media.waveform ?? []}
        mine={mine}
        emoji={m.emoji}
        color={m.color}
        uploading={uploading || (m.status === "pending" && !media.localUrl)}
      />
    );
  }

  const box = fitBox(media.width, media.height);

  // ----- Video -----
  if (media.kind === "video") {
    return (
      <div
        className="group/media relative max-w-full overflow-hidden rounded-lg bg-black"
        style={box.style}
        onClick={(e) => e.stopPropagation()}
      >
        <video
          src={url}
          width={box.w0}
          height={box.h0}
          controls={!uploading}
          // Our download button saves it with a proper name; the browser's own would use the server id.
          controlsList="nodownload"
          playsInline
          preload="metadata"
          className="block h-auto max-h-[360px] min-h-24 w-full object-contain"
          aria-label="Video"
        />
        {uploading && <UploadOverlay progress={media.progress ?? 0} />}
        {!uploading && !m.status && (
          <span className="pointer-events-none absolute top-2 left-2 inline-flex items-center gap-1 rounded bg-black/45 px-1.5 py-0.5 text-[11px] text-white">
            <Play className="h-3 w-3 fill-current" /> Video
          </span>
        )}
        {canDownload && <DownloadButton url={url} filename={filename} className={downloadClass} />}
      </div>
    );
  }

  // ----- Photo -----
  return (
    <div className="group/media relative max-w-full" style={box.style}>
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        if (!uploading && url) onOpenImage(url, filename);
      }}
      className="relative block w-full overflow-hidden rounded-lg bg-muted/20"
      aria-label="Open photo"
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- user uploads served by our own API */}
      <img
        src={url}
        alt="Photo"
        width={box.w0}
        height={box.h0}
        className="block h-auto max-h-[360px] min-h-24 w-full rounded-lg object-cover"
        loading="lazy"
        draggable={false}
      />
      {uploading && <UploadOverlay progress={media.progress ?? 0} />}
    </button>
    {canDownload && <DownloadButton url={url} filename={filename} className={downloadClass} />}
    </div>
  );
}
