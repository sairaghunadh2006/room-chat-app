"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, Pause, Play, SendHorizontal, Trash2 } from "lucide-react";
import { PLAY_EVENT } from "./VoicePlayer";
import { MAX_VOICE_SECONDS } from "@/lib/media";
import { formatDuration } from "@/lib/messagePreview";
import type { RecorderState, VoiceResult } from "@/lib/useVoiceRecorder";

/** A paused recording waiting for the user to listen back and decide. */
export type PendingVoiceNote = { clip: VoiceResult; url: string };

type Props = {
  state: RecorderState;
  elapsed: number;
  liveLevels: number[];
  pending: PendingVoiceNote | null;
  /** Finishing the recording for sending. */
  busy: boolean;
  connected: boolean;
  onDiscard: () => void;
  onPause: () => void;
  onResume: () => void;
  onSend: () => void;
};

const roundButton = "flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition disabled:opacity-40";

/**
 * Takes the place of the text box while a voice message is being made:
 * recording (trash · blinking dot, timer, live waveform · pause · send) and, after pausing,
 * preview (trash · play/pause, scrubber · mic to keep recording · send). Sending is always a click.
 */
export default function VoiceRecorderBar({ state, elapsed, liveLevels, pending, busy, connected, onDiscard, onPause, onResume, onSend }: Props) {
  const recording = state === "recording" || state === "starting";
  const atLimit = elapsed >= MAX_VOICE_SECONDS - 0.05;
  const nearLimit = elapsed >= MAX_VOICE_SECONDS - 10;

  return (
    <div className="flex min-w-0 flex-1 items-center gap-2 animate-pop-in" role="group" aria-label="Voice message">
      <button
        type="button"
        onClick={onDiscard}
        disabled={busy}
        className={`${roundButton} text-muted hover:bg-rose-500/10 hover:text-rose-500`}
        aria-label="Delete voice message"
        title="Delete"
      >
        <Trash2 className="h-5 w-5" />
      </button>

      <div className="flex h-11 min-w-0 flex-1 items-center gap-3 rounded-3xl bg-surface px-3.5 text-fg">
        {pending ? (
          <VoicePreview key={pending.url} note={pending} />
        ) : recording ? (
          <>
            <span className="rec-blink h-2.5 w-2.5 shrink-0 rounded-full bg-rose-500" aria-hidden />
            <span className={`shrink-0 text-sm tabular-nums ${nearLimit ? "font-semibold text-rose-500" : ""}`} aria-live="off">
              {state === "starting" ? "Starting mic…" : formatDuration(elapsed)}
            </span>
            <span className="sr-only" aria-live="polite">
              {state === "recording" ? "Recording" : ""}
            </span>
            <div className="flex h-7 min-w-0 flex-1 items-center justify-end gap-[2px] overflow-hidden" aria-hidden>
              {liveLevels.map((v, i) => (
                <span
                  key={i}
                  className="w-[3px] shrink-0 rounded-full bg-rose-500/70 transition-[height] duration-75"
                  style={{ height: `${Math.max(12, v)}%` }}
                />
              ))}
            </div>
          </>
        ) : (
          // Paused, the clip is being put together for the preview.
          <span className="flex items-center gap-2 text-sm text-muted">
            <Loader2 className="h-4 w-4 animate-spin" /> Preparing preview…
          </span>
        )}
      </div>

      {recording ? (
        <button
          type="button"
          onClick={onPause}
          disabled={state !== "recording" || busy}
          className={`${roundButton} border-2 border-rose-500 text-rose-500 hover:bg-rose-500/10`}
          aria-label="Pause and listen back"
          title="Pause and listen back"
        >
          <Pause className="h-5 w-5 fill-current" />
        </button>
      ) : (
        <button
          type="button"
          onClick={onResume}
          disabled={!pending || busy || atLimit}
          className={`${roundButton} border-2 border-rose-500 text-rose-500 hover:bg-rose-500/10`}
          aria-label="Continue recording"
          title={atLimit ? "Voice messages can be up to 2 minutes" : "Continue recording"}
        >
          <Mic className="h-5 w-5" />
        </button>
      )}

      <button
        type="button"
        onClick={onSend}
        disabled={!connected || busy || state === "starting"}
        className={`${roundButton} bg-mint-dark text-white hover:bg-pine disabled:bg-muted/40`}
        aria-label="Send voice message"
        title="Send"
      >
        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <SendHorizontal className="h-5 w-5" />}
      </button>
    </div>
  );
}

/** Listen back to the paused recording: play/pause, a waveform scrubber and the time. */
function VoicePreview({ note }: { note: PendingVoiceNote }) {
  const audio = useRef<HTMLAudioElement>(null);
  const id = useRef(Math.random().toString(36).slice(2));
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const total = note.clip.duration;
  const progress = total ? Math.min(1, current / total) : 0;
  const bars = note.clip.waveform;

  // Only one voice message plays at a time (shared with the chat's voice notes).
  useEffect(() => {
    const onOther = (e: Event) => {
      if ((e as CustomEvent).detail !== id.current) audio.current?.pause();
    };
    window.addEventListener(PLAY_EVENT, onOther);
    return () => window.removeEventListener(PLAY_EVENT, onOther);
  }, []);

  // Smooth progress while playing (timeupdate only fires a few times a second).
  useEffect(() => {
    if (!playing) return;
    let frame = requestAnimationFrame(function tick() {
      const el = audio.current;
      if (el) setCurrent(Math.min(total, el.currentTime));
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, total]);

  async function toggle() {
    const el = audio.current;
    if (!el) return;
    if (playing) return el.pause();
    window.dispatchEvent(new CustomEvent(PLAY_EVENT, { detail: id.current }));
    try {
      await el.play();
    } catch {
      // decoding error: nothing to play
    }
  }

  function seek(seconds: number) {
    const el = audio.current;
    if (!el) return;
    el.currentTime = seconds;
    setCurrent(seconds);
  }

  return (
    <>
      <button
        type="button"
        onClick={toggle}
        className="-ml-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-fg transition hover:bg-surface-3"
        aria-label={playing ? "Pause preview" : "Play preview"}
      >
        {playing ? <Pause className="h-5 w-5 fill-current" /> : <Play className="h-5 w-5 fill-current" />}
      </button>
      <div className="relative flex h-7 min-w-0 flex-1 items-center gap-[2px]">
        {bars.map((v, i) => (
          <span
            key={i}
            className={`w-[3px] flex-1 rounded-full ${i / bars.length < progress ? "bg-mint-dark dark:bg-mint" : "bg-muted/40"}`}
            style={{ height: `${Math.max(12, v)}%` }}
            aria-hidden
          />
        ))}
        {/* Invisible range input on top: drag/click/arrow keys to scrub. */}
        <input
          type="range"
          min={0}
          max={total}
          step={0.05}
          value={current}
          onChange={(e) => seek(Number(e.target.value))}
          aria-label="Seek in voice message"
          aria-valuetext={`${formatDuration(current)} of ${formatDuration(total)}`}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </div>
      <span className="shrink-0 text-sm text-muted tabular-nums">{formatDuration(playing || current > 0 ? current : total)}</span>
      <audio
        ref={audio}
        src={note.url}
        preload="auto"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrent(0);
        }}
      />
    </>
  );
}
