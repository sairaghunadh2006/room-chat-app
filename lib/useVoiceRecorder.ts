"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MAX_VOICE_SECONDS } from "./media";

export type VoiceResult = { blob: Blob; mime: string; duration: number; waveform: number[] };
/** idle → starting (mic permission) → recording ⇄ paused → (finish | discard) → idle */
export type RecorderState = "idle" | "starting" | "recording" | "paused";

const BARS = 40;
const SAMPLE_MS = 80;
const MIME_CANDIDATES = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4", "audio/webm"];

function pickMime() {
  if (typeof MediaRecorder === "undefined") return null;
  return MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported(m)) ?? "";
}

/** Squash many level samples into `bars` peaks scaled to 0..100. */
function toWaveform(levels: number[], bars = BARS) {
  if (levels.length === 0) return Array(bars).fill(8);
  const out: number[] = [];
  for (let i = 0; i < bars; i++) {
    const from = Math.floor((i * levels.length) / bars);
    const to = Math.max(from + 1, Math.floor(((i + 1) * levels.length) / bars));
    out.push(Math.max(...levels.slice(from, to)));
  }
  const peak = Math.max(...out, 1);
  return out.map((v) => Math.max(6, Math.round((v / peak) * 100)));
}

/** Ask the recorder for everything buffered so far and wait until it has been handed over. */
function flush(recorder: MediaRecorder) {
  return new Promise<void>((resolve) => {
    if (recorder.state === "inactive") return resolve();
    const timer = setTimeout(resolve, 800);
    recorder.addEventListener(
      "dataavailable",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
    try {
      recorder.requestData();
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}

type Session = {
  stream: MediaStream;
  recorder: MediaRecorder;
  chunks: Blob[];
  ctx: AudioContext;
  sampler: ReturnType<typeof setInterval>;
  /** Recorded time from finished segments (pauses excluded). */
  activeMs: number;
  /** When the current segment started; null while paused. */
  segmentStart: number | null;
};

/** Seconds actually recorded (pauses excluded). */
function durationOf(s: Session) {
  return (s.activeMs + (s.segmentStart !== null ? Date.now() - s.segmentStart : 0)) / 1000;
}

/** The clip recorded so far: a playable Blob plus its length and waveform. */
function snapshot(s: Session, levels: number[]): VoiceResult {
  const mime = s.recorder.mimeType || s.chunks[0]?.type || "audio/webm";
  return { blob: new Blob(s.chunks, { type: mime }), mime, duration: durationOf(s), waveform: toWaveform(levels) };
}

/**
 * Voice note recording with MediaRecorder. Nothing here ever sends anything:
 * - `start()` begins recording,
 * - `pause()` pauses and returns the clip so far (playable, for a preview),
 * - `resume()` carries on recording into the same clip,
 * - `finish()` stops and returns the final clip, `discard()` throws it away.
 * `onLimit` gets the preview clip when recording pauses itself at the length limit.
 */
export function useVoiceRecorder(onLimit: (clip: VoiceResult) => void) {
  const [state, setState] = useState<RecorderState>("idle");
  const [elapsed, setElapsed] = useState(0);
  const [liveLevels, setLiveLevels] = useState<number[]>([]);
  const session = useRef<Session | null>(null);
  const levels = useRef<number[]>([]);
  // Set when recording is discarded while the mic permission prompt / startup is still pending.
  const cancelledDuringStart = useRef(false);
  const limitCallback = useRef(onLimit);
  useEffect(() => {
    limitCallback.current = onLimit;
  });

  const supported = typeof window !== "undefined" && !!navigator.mediaDevices?.getUserMedia && pickMime() !== null;

  const teardown = useCallback(() => {
    const s = session.current;
    session.current = null;
    if (!s) return;
    clearInterval(s.sampler);
    s.stream.getTracks().forEach((t) => t.stop());
    s.ctx.close().catch(() => {});
  }, []);

  const reset = useCallback(() => {
    teardown();
    setState("idle");
    setElapsed(0);
    setLiveLevels([]);
  }, [teardown]);

  /** Pause and hand back everything recorded so far, for previewing. */
  const pause = useCallback(async (): Promise<VoiceResult | null> => {
    const s = session.current;
    if (!s || s.recorder.state !== "recording") return null;
    s.recorder.pause();
    if (s.segmentStart !== null) s.activeMs += Date.now() - s.segmentStart;
    s.segmentStart = null;
    setElapsed(durationOf(s));
    setState("paused");
    await flush(s.recorder);
    if (session.current !== s) return null; // discarded meanwhile
    const clip = snapshot(s, levels.current);
    return clip.blob.size > 0 ? clip : null;
  }, []);

  const resume = useCallback(() => {
    const s = session.current;
    if (!s || s.recorder.state !== "paused" || durationOf(s) >= MAX_VOICE_SECONDS) return false;
    s.segmentStart = Date.now();
    s.recorder.resume();
    setState("recording");
    return true;
  }, []);

  /** Stop for good and return the final clip (null if nothing was recorded). */
  const finish = useCallback((): Promise<VoiceResult | null> => {
    const s = session.current;
    if (!s) return Promise.resolve(null);
    if (s.segmentStart !== null) s.activeMs += Date.now() - s.segmentStart;
    s.segmentStart = null;
    return new Promise((resolve) => {
      s.recorder.onstop = () => {
        const clip = snapshot(s, levels.current);
        reset();
        resolve(clip.blob.size > 0 ? clip : null);
      };
      if (s.recorder.state !== "inactive") s.recorder.stop();
      else s.recorder.onstop?.(new Event("stop"));
    });
  }, [reset]);

  /** Throw the recording away and release the microphone. */
  const discard = useCallback(() => {
    const s = session.current;
    if (!s) {
      cancelledDuringStart.current = true; // the mic wasn't ready yet
      setState("idle");
      return;
    }
    s.recorder.onstop = null;
    if (s.recorder.state !== "inactive") s.recorder.stop();
    reset();
  }, [reset]);

  const start = useCallback(async () => {
    if (session.current || !supported) return;
    cancelledDuringStart.current = false;
    setState("starting");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      setState("idle");
      const name = (e as DOMException).name;
      throw new Error(
        name === "NotAllowedError"
          ? "Microphone access was blocked. Allow it in your browser to send voice messages."
          : "No microphone was found.",
      );
    }
    if (cancelledDuringStart.current) {
      // Discarded while the permission prompt was open: don't start recording.
      stream.getTracks().forEach((t) => t.stop());
      setState("idle");
      return;
    }

    const mime = pickMime() || undefined;
    const recorder = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 32000 } : undefined);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data);

    // Level meter for the live waveform and the stored one.
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Uint8Array(analyser.fftSize);
    levels.current = [];
    setLiveLevels([]);
    setElapsed(0);
    const s: Session = { stream, recorder, chunks, ctx, sampler: 0 as unknown as ReturnType<typeof setInterval>, activeMs: 0, segmentStart: Date.now() };
    s.sampler = setInterval(() => {
      if (recorder.state !== "recording") return; // paused: no levels, clock stopped
      analyser.getByteTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += (v - 128) * (v - 128);
      const rms = Math.sqrt(sum / buf.length); // 0..~128
      const level = Math.min(100, Math.round(rms * 2.2));
      levels.current.push(level);
      setLiveLevels((prev) => [...prev.slice(-29), level]);
      const secs = durationOf(s);
      setElapsed(secs);
      // At the limit: pause into the preview. The user still decides whether to send.
      if (secs >= MAX_VOICE_SECONDS) pause().then((clip) => clip && limitCallback.current(clip));
    }, SAMPLE_MS);

    session.current = s;
    recorder.start(250);
    setState("recording");
  }, [supported, pause]);

  // Never leave the mic on.
  useEffect(() => teardown, [teardown]);

  return { state, elapsed, liveLevels, supported, start, pause, resume, finish, discard };
}
