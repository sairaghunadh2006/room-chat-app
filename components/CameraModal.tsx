"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Check, Loader2, RefreshCw, RotateCcw, SwitchCamera, X } from "lucide-react";

type Props = {
  onClose: () => void;
  /** The snapped photo, as a JPEG file (goes on to the normal photo preview). */
  onCapture: (file: File) => void;
};

/** Live webcam capture with getUserMedia: snap, retake, use. */
export default function CameraModal({ onClose, onCapture }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [facing, setFacing] = useState<"user" | "environment">("user");
  const [canSwitch, setCanSwitch] = useState(false);
  const [state, setState] = useState<"starting" | "live" | "error">("starting");
  const [error, setError] = useState("");
  const [shot, setShot] = useState<{ url: string; blob: Blob } | null>(null);
  const [flash, setFlash] = useState(false);

  const stop = useCallback(() => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  }, []);

  const start = useCallback(async () => {
    stop();
    setState("starting");
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Your browser can't use the camera here. Camera access needs HTTPS or localhost.");
      setState("error");
      return;
    }
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      stream.current = s;
      if (video.current) {
        video.current.srcObject = s;
        await video.current.play().catch(() => {});
      }
      const devices = await navigator.mediaDevices.enumerateDevices();
      setCanSwitch(devices.filter((d) => d.kind === "videoinput").length > 1);
      setState("live");
    } catch (e) {
      const name = (e as DOMException).name;
      setError(
        name === "NotAllowedError"
          ? "Camera access was blocked. Allow it in your browser's site settings, then try again."
          : name === "NotFoundError" || name === "OverconstrainedError"
            ? "No camera was found."
            : name === "NotReadableError"
              ? "The camera is being used by another app."
              : "Couldn't start the camera.",
      );
      setState("error");
    }
  }, [facing, stop]);

  useEffect(() => {
    if (!shot) start();
    return stop;
  }, [start, stop, shot]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  useEffect(() => () => {
    if (shot) URL.revokeObjectURL(shot.url);
  }, [shot]);

  function snap() {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    const ctx = canvas.getContext("2d")!;
    if (facing === "user") {
      // Save the selfie the way it looked in the (mirrored) preview.
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(v, 0, 0);
    setFlash(true);
    setTimeout(() => setFlash(false), 150);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        stop(); // camera light off while reviewing
        setShot({ blob, url: URL.createObjectURL(blob) });
      },
      "image/jpeg",
      0.9,
    );
  }

  function use() {
    if (!shot) return;
    const name = `camera-${new Date().toISOString().replace(/[:.]/g, "-")}.jpg`;
    onCapture(new File([shot.blob], name, { type: "image/jpeg" }));
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black text-white" role="dialog" aria-modal="true" aria-label="Camera">
      <div className="flex items-center justify-between px-4 py-3">
        <button onClick={onClose} className="rounded-full p-2 hover:bg-white/10" aria-label="Close camera">
          <X className="h-6 w-6" />
        </button>
        <span className="text-sm text-white/70">{shot ? "Review photo" : "Take a photo"}</span>
        {canSwitch && !shot ? (
          <button
            onClick={() => setFacing((f) => (f === "user" ? "environment" : "user"))}
            className="rounded-full p-2 hover:bg-white/10"
            aria-label="Switch camera"
          >
            <SwitchCamera className="h-6 w-6" />
          </button>
        ) : (
          <span className="w-10" />
        )}
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden">
        {shot ? (
          // eslint-disable-next-line @next/next/no-img-element -- local snapshot
          <img src={shot.url} alt="Captured photo" className="max-h-full max-w-full object-contain" />
        ) : (
          <video
            ref={video}
            playsInline
            muted
            className={`max-h-full max-w-full object-contain ${facing === "user" ? "-scale-x-100" : ""} ${state === "live" ? "" : "opacity-0"}`}
          />
        )}
        {!shot && state === "starting" && (
          <div className="absolute inset-0 flex items-center justify-center gap-2 text-white/80">
            <Loader2 className="h-6 w-6 animate-spin" /> Starting camera…
          </div>
        )}
        {!shot && state === "error" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center">
            <Camera className="h-10 w-10 text-white/50" />
            <p className="max-w-sm text-white/85">{error}</p>
            <button onClick={start} className="inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-2 text-sm hover:bg-white/25">
              <RefreshCw className="h-4 w-4" /> Try again
            </button>
          </div>
        )}
        {flash && <div className="pointer-events-none absolute inset-0 bg-white/80" />}
      </div>

      <div className="flex items-center justify-center gap-10 px-4 pt-4 pb-8">
        {shot ? (
          <>
            <button
              onClick={() => setShot(null)}
              className="flex flex-col items-center gap-1 text-sm text-white/80 hover:text-white"
              aria-label="Retake"
            >
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/15">
                <RotateCcw className="h-5 w-5" />
              </span>
              Retake
            </button>
            <button onClick={use} className="flex flex-col items-center gap-1 text-sm text-white" aria-label="Use photo">
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-mint text-ink">
                <Check className="h-7 w-7" />
              </span>
              Use photo
            </button>
          </>
        ) : (
          <button
            onClick={snap}
            disabled={state !== "live"}
            className="h-[72px] w-[72px] rounded-full border-4 border-white bg-white/20 transition hover:bg-white/40 active:scale-95 disabled:opacity-40"
            aria-label="Take photo"
          />
        )}
      </div>
    </div>
  );
}
