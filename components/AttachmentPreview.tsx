"use client";

import { useEffect, useState } from "react";
import { ImageOff, Loader2, SendHorizontal, X } from "lucide-react";
import { ViewOnceIcon } from "./MediaContent";
import chatConfig from "@/lib/chat-config.json";
import type { MediaKind } from "@/lib/types";

type Props = {
  file: File;
  kind: MediaKind;
  replyingTo: string | null;
  onCancel: () => void;
  onSend: (opts: { caption: string; viewOnce: boolean }) => void;
};

export default function AttachmentPreview({ file, kind, replyingTo, onCancel, onSend }: Props) {
  // The preview URL is created and released by the same effect, so it lives exactly as long as this
  // file is on screen: it's revoked when the modal closes (unmount) or the file changes, never on a
  // re-render. (Creating it in useMemo and revoking it in an effect broke under StrictMode, which
  // runs effect cleanups once on mount and left the <img> pointing at a revoked URL.)
  const [preview, setPreview] = useState<{ file: File; url: string } | null>(null);
  const [failed, setFailed] = useState<File | null>(null);
  const [caption, setCaption] = useState("");
  const [viewOnce, setViewOnce] = useState(false);

  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    setPreview({ file, url: objectUrl });
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  // Only use a URL made for the current file (a new file shows the spinner until its URL is ready).
  const url = preview?.file === file ? preview.url : null;
  const broken = failed === file;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const sizeMb = (file.size / 1048576).toFixed(file.size < 1048576 ? 2 : 1);
  const send = () => onSend({ caption: viewOnce ? "" : caption.trim(), viewOnce });

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/90 text-white" role="dialog" aria-modal="true" aria-label="Send attachment">
      <div className="flex items-center gap-3 px-4 py-3">
        <button onClick={onCancel} className="rounded-full p-2 hover:bg-white/10" aria-label="Cancel">
          <X className="h-6 w-6" />
        </button>
        <div className="min-w-0">
          <div className="truncate text-sm font-medium">{file.name || (kind === "image" ? "Photo" : "Video")}</div>
          <div className="text-xs text-white/60">
            {kind === "image" ? "Photo" : "Video"} · {sizeMb} MB
            {replyingTo && <> · replying to {replyingTo}</>}
          </div>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-4">
        {broken ? (
          <div className="flex flex-col items-center gap-2 text-center text-sm text-white/70">
            <ImageOff className="h-10 w-10" />
            This {kind === "image" ? "photo" : "video"} can&apos;t be previewed in this browser, but it can still be sent.
          </div>
        ) : !url ? (
          <Loader2 className="h-8 w-8 animate-spin text-white/60" aria-label="Loading preview" />
        ) : kind === "image" ? (
          // eslint-disable-next-line @next/next/no-img-element -- local object URL preview
          <img
            key={url}
            src={url}
            alt={file.name || "Selected photo"}
            onError={() => setFailed(file)}
            className="block h-auto max-h-[70vh] w-auto max-w-[90vw] rounded-lg object-contain shadow-2xl"
            draggable={false}
          />
        ) : (
          <video
            key={url}
            src={url}
            controls
            playsInline
            onError={() => setFailed(file)}
            className="block max-h-[70vh] max-w-[90vw] rounded-lg bg-black object-contain shadow-2xl"
          />
        )}
      </div>

      <div className="mx-auto flex w-full max-w-2xl items-center gap-2 px-4 pt-2 pb-5">
        {kind === "image" && (
          <button
            type="button"
            onClick={() => setViewOnce((v) => !v)}
            aria-pressed={viewOnce}
            title={viewOnce ? "View once is on: the photo disappears after it's opened" : "Turn on view once"}
            className={`flex h-11 shrink-0 items-center gap-2 rounded-full px-3 text-sm font-medium transition ${
              viewOnce ? "bg-mint text-ink" : "bg-white/10 text-white hover:bg-white/20"
            }`}
          >
            <ViewOnceIcon className="h-6 w-6" />
            <span className="hidden sm:inline">View once</span>
          </button>
        )}
        <input
          autoFocus
          value={viewOnce ? "" : caption}
          disabled={viewOnce}
          onChange={(e) => setCaption(e.target.value.slice(0, chatConfig.maxText))}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          placeholder={viewOnce ? "View-once photos can't have captions" : "Add a caption…"}
          aria-label="Caption"
          className="h-11 min-w-0 flex-1 rounded-full bg-white/10 px-4 text-[15px] text-white outline-none placeholder:text-white/50 focus:bg-white/15 disabled:opacity-60"
        />
        <button
          type="button"
          onClick={send}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-mint text-ink transition hover:bg-mint-dark hover:text-white"
          aria-label="Send"
        >
          <SendHorizontal className="h-5 w-5" />
        </button>
      </div>
      {viewOnce && (
        <p className="-mt-3 pb-4 text-center text-xs text-white/70">
          Each person can open this photo once. It can&apos;t be saved from the app, and it&apos;s erased once everyone has seen it.
        </p>
      )}
    </div>
  );
}
