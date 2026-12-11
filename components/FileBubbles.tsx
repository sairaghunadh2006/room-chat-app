"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, Download, Headphones, Loader2, Pause, Play } from "lucide-react";
import { PLAY_EVENT } from "./VoicePlayer";
import DownloadButton from "./DownloadButton";
import { useDownload } from "@/lib/download";
import { fileExtension, formatBytes, formatDuration } from "@/lib/messagePreview";
import type { MediaInfo } from "@/lib/types";

/** Badge colors by document family. */
function badgeColor(ext: string) {
  if (ext === "PDF") return "#e5383b";
  if (["DOC", "DOCX", "ODT", "RTF", "PAGES"].includes(ext)) return "#2b6cb0";
  if (["XLS", "XLSX", "ODS", "CSV", "NUMBERS"].includes(ext)) return "#1f8a4c";
  if (["PPT", "PPTX", "ODP", "KEY"].includes(ext)) return "#dd6b20";
  if (["ZIP", "RAR", "7Z", "TAR", "GZ"].includes(ext)) return "#b7791f";
  return "#64748b";
}

function ProgressRing({ progress }: { progress: number }) {
  const r = 15;
  const c = 2 * Math.PI * r;
  return (
    <svg width="40" height="40" viewBox="0 0 40 40" className="-rotate-90" aria-label={`Uploading ${Math.round(progress * 100)}%`}>
      <circle cx="20" cy="20" r={r} stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" fill="none" />
      <circle
        cx="20"
        cy="20"
        r={r}
        stroke="currentColor"
        strokeWidth="3"
        fill="none"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - progress)}
      />
    </svg>
  );
}

type FileProps = { media: MediaInfo; url: string; filename: string; uploading: boolean; pending: boolean };

/** Document card: extension badge, name, size. Clicking anywhere on it downloads the file under its original name. */
export function FileCard({ media, url, filename, uploading, pending }: FileProps) {
  const ext = fileExtension(media.name);
  const name = media.name ?? "Document";
  const ready = !uploading && !pending && Boolean(media.id);
  const { state, start } = useDownload(ready ? url : null, filename);

  const body = (
    <>
      <span
        className="relative flex h-11 w-9 shrink-0 items-end justify-center rounded-md pb-1 text-[9px] font-bold tracking-wide text-white"
        style={{ backgroundColor: badgeColor(ext) }}
        aria-hidden
      >
        <span className="absolute top-0 right-0 h-2.5 w-2.5 rounded-bl-sm bg-white/35" />
        {ext.slice(0, 4)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-sm font-medium break-all text-fg" title={name}>
          {name}
        </span>
        <span className={`mt-0.5 block text-xs ${state === "failed" ? "text-rose-500" : "text-muted"}`}>
          {state === "failed" ? "Download failed. Tap to try again" : state === "busy" ? "Downloading…" : `${ext} · ${formatBytes(media.size)}`}
        </span>
      </span>
      {uploading ? (
        <span className="text-mint-dark dark:text-mint">
          <ProgressRing progress={media.progress ?? 0} />
        </span>
      ) : pending ? (
        <Loader2 className="h-5 w-5 animate-spin text-muted" />
      ) : (
        <span
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line text-muted transition group-hover/doc:bg-surface-3 group-hover/doc:text-fg"
          aria-hidden
        >
          {state === "busy" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : state === "failed" ? (
            <AlertCircle className="h-4 w-4 text-rose-500" />
          ) : (
            <Download className="h-4 w-4" />
          )}
        </span>
      )}
    </>
  );

  const card = "flex w-[15.5rem] items-center gap-3 rounded-md bg-quote p-2.5 text-left sm:w-[17.5rem]";
  if (!ready) return <div className={card}>{body}</div>;
  return (
    <button
      type="button"
      data-download
      onClick={(e) => {
        e.stopPropagation();
        start();
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      disabled={state === "busy"}
      aria-busy={state === "busy"}
      aria-label={`Download ${filename} (${formatBytes(media.size)})`}
      title={`Download ${filename}`}
      className={`group/doc ${card} cursor-pointer transition hover:brightness-[0.97] focus-visible:ring-2 focus-visible:ring-mint disabled:cursor-progress dark:hover:brightness-110`}
    >
      {body}
    </button>
  );
}

/** Inline player for uploaded audio files (mp3, wav, m4a…). Voice notes use VoicePlayer. */
export function AudioFilePlayer({ media, url, filename, uploading, pending }: FileProps) {
  const audio = useRef<HTMLAudioElement>(null);
  const id = useRef(Math.random().toString(36).slice(2));
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(media.duration ?? 0);
  const name = media.name ?? "Audio";

  useEffect(() => {
    const onOther = (e: Event) => {
      if ((e as CustomEvent).detail !== id.current) audio.current?.pause();
    };
    window.addEventListener(PLAY_EVENT, onOther);
    return () => window.removeEventListener(PLAY_EVENT, onOther);
  }, []);

  async function toggle(e: React.MouseEvent) {
    e.stopPropagation();
    const el = audio.current;
    if (!el) return;
    if (playing) return el.pause();
    window.dispatchEvent(new CustomEvent(PLAY_EVENT, { detail: id.current }));
    await el.play().catch(() => {});
  }

  return (
    <div className="w-[15.5rem] rounded-md bg-quote p-2.5 sm:w-[17.5rem]" onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center gap-2.5">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#fa6533] text-white" aria-hidden>
          <Headphones className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-fg" title={name}>
            {name}
          </div>
          <div className="text-xs text-muted">
            {fileExtension(name)} · {formatBytes(media.size)}
          </div>
        </div>
        {!uploading && !pending && media.id && (
          <DownloadButton
            url={url}
            filename={filename}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-surface-3 hover:text-fg disabled:cursor-progress"
          />
        )}
      </div>
      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          onClick={toggle}
          disabled={uploading}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-mint-dark text-white transition hover:bg-pine disabled:opacity-50"
          aria-label={playing ? `Pause ${name}` : `Play ${name}`}
        >
          {uploading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : playing ? (
            <Pause className="h-4 w-4 fill-current" />
          ) : (
            <Play className="h-4 w-4 translate-x-px fill-current" />
          )}
        </button>
        <input
          type="range"
          min={0}
          max={duration || 0}
          step={0.1}
          value={Math.min(current, duration || 0)}
          disabled={!duration || uploading}
          onChange={(e) => {
            const t = Number(e.target.value);
            if (audio.current) audio.current.currentTime = t;
            setCurrent(t);
          }}
          className="h-1 min-w-0 flex-1 cursor-pointer accent-[#1da851]"
          aria-label="Seek"
        />
        <span className="w-[4.5rem] shrink-0 text-right text-[11px] text-muted tabular-nums">
          {formatDuration(current)} / {formatDuration(duration)}
        </span>
      </div>
      <audio
        ref={audio}
        src={url}
        preload="metadata"
        onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setDuration(e.currentTarget.duration)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrent(0);
        }}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
      />
    </div>
  );
}
