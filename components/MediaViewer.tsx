"use client";

import { useEffect } from "react";
import { X } from "lucide-react";
import { ViewOnceIcon } from "./MediaContent";
import DownloadButton from "./DownloadButton";

type Props = {
  url: string;
  viewOnce?: boolean;
  /** Name the download is saved as (no download at all for view-once). */
  filename?: string;
  onClose: () => void;
};

/** Full-screen photo viewer. In view-once mode there's no download and the image can't be dragged out. */
export default function MediaViewer({ url, viewOnce, filename, onClose }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black/95 text-white animate-pop-in"
      role="dialog"
      aria-modal="true"
      aria-label={viewOnce ? "View once photo" : "Photo"}
      onClick={onClose}
      // View once: no "Save image as…", no dragging the picture out.
      onContextMenu={viewOnce ? (e) => e.preventDefault() : undefined}
      onDragStart={viewOnce ? (e) => e.preventDefault() : undefined}
    >
      <div className="flex items-center gap-2 px-4 py-3" onClick={(e) => e.stopPropagation()}>
        {viewOnce ? (
          <div className="flex items-center gap-2 text-sm text-white/80">
            <ViewOnceIcon className="h-6 w-6" /> View once photo · it disappears when you close it
          </div>
        ) : (
          <span className="text-sm text-white/70">Photo</span>
        )}
        <div className="flex-1" />
        {!viewOnce && filename && (
          <DownloadButton url={url} filename={filename} className="rounded-full p-2 transition hover:bg-white/10" iconClassName="h-5 w-5" />
        )}
        <button onClick={onClose} className="rounded-full p-2 hover:bg-white/10" aria-label="Close">
          <X className="h-6 w-6" />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center p-4">
        {/* eslint-disable-next-line @next/next/no-img-element -- user media from our own API / object URL */}
        <img
          src={url}
          alt={viewOnce ? "View once photo" : "Photo"}
          draggable={false}
          onClick={(e) => e.stopPropagation()}
          className={`max-h-full max-w-full rounded-lg object-contain ${viewOnce ? "pointer-events-none select-none" : ""}`}
        />
      </div>
    </div>
  );
}
