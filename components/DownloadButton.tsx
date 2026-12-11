"use client";

import { AlertCircle, Download, Loader2 } from "lucide-react";
import { useDownload } from "@/lib/download";

type Props = {
  url: string;
  filename: string;
  className: string;
  iconClassName?: string;
};

/** Icon button that saves a file under `filename`. Shows a spinner while fetching, and a retry icon if it failed. */
export default function DownloadButton({ url, filename, className, iconClassName = "h-4 w-4" }: Props) {
  const { state, start } = useDownload(url, filename);
  const label = state === "failed" ? `Couldn't download ${filename}. Try again` : `Download ${filename}`;
  return (
    <button
      type="button"
      data-download
      onClick={(e) => {
        e.stopPropagation();
        start();
      }}
      // Don't let a quick double click count as "double-click to ❤️" on the bubble.
      onDoubleClick={(e) => e.stopPropagation()}
      disabled={state === "busy"}
      aria-label={label}
      title={state === "failed" ? "Download failed. Click to try again" : "Download"}
      aria-busy={state === "busy"}
      className={className}
    >
      {state === "busy" ? (
        <Loader2 className={`${iconClassName} animate-spin`} />
      ) : state === "failed" ? (
        <AlertCircle className={`${iconClassName} text-rose-400`} />
      ) : (
        <Download className={iconClassName} />
      )}
    </button>
  );
}
