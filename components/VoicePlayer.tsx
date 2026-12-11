"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, Pause, Play } from "lucide-react";
import Avatar from "./Avatar";
import { formatDuration } from "@/lib/messagePreview";

// Shared by voice notes and audio files: only one plays at a time.
export const PLAY_EVENT = "roomchat:voice-play";
const RATES = [1, 1.5, 2];

type Props = {
  src: string;
  /** Recorded length in seconds (MediaRecorder WebM files often report Infinity, so we trust this). */
  duration: number;
  waveform: number[];
  mine: boolean;
  emoji: string;
  color: string;
  uploading?: boolean;
};

export default function VoicePlayer({ src, duration, waveform, mine, emoji, color, uploading }: Props) {
  const audio = useRef<HTMLAudioElement>(null);
  const id = useRef(Math.random().toString(36).slice(2));
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [rate, setRate] = useState(1);
  const [played, setPlayed] = useState(false);

  const total = duration > 0 ? duration : 0;
  const progress = total ? Math.min(1, current / total) : 0;
  const bars = waveform.length ? waveform : Array(40).fill(20);

  // Only one voice note plays at a time.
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
    el.playbackRate = rate;
    try {
      await el.play();
      setPlayed(true);
    } catch {
      // autoplay/decoding error: nothing to do
    }
  }

  function seek(e: React.MouseEvent<HTMLDivElement>) {
    e.stopPropagation();
    const el = audio.current;
    if (!el || !total) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    el.currentTime = ratio * total;
    setCurrent(ratio * total);
  }

  function cycleRate(e: React.MouseEvent) {
    e.stopPropagation();
    const next = RATES[(RATES.indexOf(rate) + 1) % RATES.length];
    setRate(next);
    if (audio.current) audio.current.playbackRate = next;
  }

  const filled = mine ? "bg-[#4a9a7f] dark:bg-[#8fd3bd]" : "bg-[#3b9fd1] dark:bg-seen";
  const empty = "bg-muted/40";

  return (
    <div className="flex w-[15.5rem] items-center gap-2.5 py-1 sm:w-[17rem]">
      {!mine && (
        <span className="relative shrink-0">
          <Avatar emoji={emoji} color={color} size="md" />
          <Mic
            className={`absolute -right-1 -bottom-1 h-4 w-4 rounded-full bg-bubble-in p-0.5 ${played ? "text-seen" : "text-mint-dark"}`}
          />
        </span>
      )}
      <button
        type="button"
        onClick={toggle}
        disabled={uploading}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted transition hover:text-fg disabled:opacity-60"
        aria-label={playing ? "Pause voice message" : "Play voice message"}
      >
        {uploading ? (
          <Loader2 className="h-6 w-6 animate-spin" />
        ) : playing ? (
          <Pause className="h-6 w-6 fill-current" />
        ) : (
          <Play className="h-6 w-6 fill-current" />
        )}
      </button>

      <div className="min-w-0 flex-1">
        <div
          className="flex h-7 cursor-pointer items-center gap-[2px]"
          onClick={seek}
          role="slider"
          aria-label="Seek"
          aria-valuemin={0}
          aria-valuemax={Math.round(total)}
          aria-valuenow={Math.round(current)}
        >
          {bars.map((v, i) => (
            <span
              key={i}
              className={`w-[3px] flex-1 rounded-full ${i / bars.length < progress ? filled : empty}`}
              style={{ height: `${Math.max(12, v)}%` }}
            />
          ))}
        </div>
        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-muted">
          <span className="tabular-nums">{formatDuration(playing || current > 0 ? current : total)}</span>
          {(playing || rate !== 1) && (
            <button
              type="button"
              onClick={cycleRate}
              className="rounded-full bg-muted/20 px-1.5 font-semibold text-fg"
              aria-label={`Playback speed ${rate}x`}
            >
              {rate}×
            </button>
          )}
        </div>
      </div>

      {mine && (
        <span className="relative shrink-0">
          <Avatar emoji={emoji} color={color} size="md" />
          <Mic className="absolute -bottom-1 -left-1 h-4 w-4 rounded-full bg-bubble-out p-0.5 text-seen" />
        </span>
      )}

      <audio
        ref={audio}
        src={src}
        preload="metadata"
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
