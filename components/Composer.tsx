"use client";

import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { Check, Mic, Paperclip, Pencil, SendHorizontal, Smile, X } from "lucide-react";
import EmojiPopover from "./EmojiPopover";
import AttachMenu, { type AttachOption } from "./AttachMenu";
import VoiceRecorderBar, { type PendingVoiceNote } from "./VoiceRecorderBar";
import { useMyStickers } from "@/lib/stickers";
import { removeFavorite, useFavoriteStickers } from "@/lib/favoriteStickers";
import chatConfig from "@/lib/chat-config.json";
import { previewText } from "@/lib/messagePreview";
import { useVoiceRecorder, type VoiceResult } from "@/lib/useVoiceRecorder";
import type { UserMessage } from "@/lib/types";

const MAX_TEXT: number = chatConfig.maxText;
const MIN_VOICE_SECONDS = 0.6;

type Props = {
  value: string;
  onChange: (text: string) => void;
  onSubmit: () => void;
  connected: boolean;
  selfId: string;
  replyTo: UserMessage | null;
  onCancelReply: () => void;
  editing: UserMessage | null;
  onCancelEdit: () => void;
  /** Arrow-Up in an empty box edits your last message, like WhatsApp Web. */
  onEditLast: () => void;
  /** A pasted photo/video. */
  onAttach: (file: File) => void;
  /** An option from the attachment menu. */
  onAttachOption: (option: AttachOption) => void;
  /** A saved sticker picked from "My Stickers" in the emoji picker. */
  onSticker: (id: string) => void;
  /** A sticker picked from the Favorites tab. */
  onFavoriteSticker: (id: string) => void;
  onVoice: (result: VoiceResult) => void;
  onNotice: (text: string) => void;
};

export type ComposerHandle = { focus: () => void; resetHeight: () => void };

function resize(el: HTMLTextAreaElement) {
  el.style.height = "auto";
  el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
}

const Composer = forwardRef<ComposerHandle, Props>(function Composer(
  { value, onChange, onSubmit, connected, selfId, replyTo, onCancelReply, editing, onCancelEdit, onEditLast, onAttach, onAttachOption, onSticker, onFavoriteSticker, onVoice, onNotice },
  ref,
) {
  const textarea = useRef<HTMLTextAreaElement>(null);
  const attachButton = useRef<HTMLButtonElement>(null);
  const [attachOpen, setAttachOpen] = useState(false);
  const stickers = useMyStickers();
  const favorites = useFavoriteStickers();
  const [emojiAnchor, setEmojiAnchor] = useState<HTMLElement | null>(null);
  const emojiButton = useRef<HTMLButtonElement>(null);
  const pendingCaret = useRef<number | null>(null);

  /** Insert at the cursor (replacing any selection). The picker stays open for more. */
  function insertEmoji(emoji: string) {
    const el = textarea.current;
    if (!el) return;
    // Read the live DOM value/selection: this can run several times before a re-render.
    const current = el.value;
    const start = el.selectionStart ?? current.length;
    const end = el.selectionEnd ?? current.length;
    const next = current.slice(0, start) + emoji + current.slice(end);
    if (next.length > MAX_TEXT) {
      onNotice(`Messages are limited to ${MAX_TEXT} characters.`);
      return;
    }
    pendingCaret.current = start + emoji.length;
    onChange(next);
  }

  // After an insert re-renders the textarea, put the caret right after the new emoji.
  useLayoutEffect(() => {
    const el = textarea.current;
    const pos = pendingCaret.current;
    if (!el || pos === null) return;
    pendingCaret.current = null;
    el.setSelectionRange(pos, pos);
    resize(el);
    // On desktop keep typing flowing into the box; on touch, don't pop the keyboard over the picker.
    if (!window.matchMedia("(pointer: coarse)").matches) el.focus({ preventScroll: true });
  }, [value]);

  // ----- Voice messages: record → (pause → listen back → resume…) → send or delete. Never auto-sent. -----
  const [pendingVoiceNote, setPendingVoiceNote] = useState<PendingVoiceNote | null>(null);
  const [voiceBusy, setVoiceBusy] = useState(false);

  // The preview's Blob URL lives until that preview is replaced, sent, deleted or the composer goes away.
  useEffect(() => {
    if (!pendingVoiceNote) return;
    const url = pendingVoiceNote.url;
    return () => URL.revokeObjectURL(url);
  }, [pendingVoiceNote]);

  const showPreview = (clip: VoiceResult) => setPendingVoiceNote({ clip, url: URL.createObjectURL(clip.blob) });

  const recorder = useVoiceRecorder((clip) => {
    showPreview(clip);
    onNotice("That's the 2-minute limit. Listen back, then send or delete it.");
  });
  const recording = recorder.state !== "idle";

  async function startRecording() {
    if (!connected) return;
    if (!recorder.supported) {
      onNotice("Voice messages need a microphone and a secure page (HTTPS or localhost).");
      return;
    }
    setEmojiAnchor(null);
    setAttachOpen(false);
    try {
      await recorder.start();
    } catch (e) {
      onNotice((e as Error).message);
    }
  }

  async function pauseRecording() {
    const clip = await recorder.pause();
    if (clip) showPreview(clip);
    else if (recorder.state !== "idle") {
      recorder.discard();
      onNotice("Nothing was recorded.");
    }
  }

  function resumeRecording() {
    if (recorder.resume()) setPendingVoiceNote(null);
  }

  function discardRecording() {
    recorder.discard();
    setPendingVoiceNote(null);
  }

  async function sendRecording() {
    if (voiceBusy) return;
    setVoiceBusy(true);
    const clip = await recorder.finish();
    setVoiceBusy(false);
    setPendingVoiceNote(null);
    if (!clip || clip.duration < MIN_VOICE_SECONDS) {
      onNotice("That voice message was too short to send.");
      return;
    }
    onVoice(clip);
  }

  useImperativeHandle(ref, () => ({
    focus: () => {
      const el = textarea.current;
      if (!el) return;
      el.focus();
      // Put the caret at the end and fit the height (e.g. when editing prefills text).
      requestAnimationFrame(() => {
        el.setSelectionRange(el.value.length, el.value.length);
        resize(el);
      });
    },
    resetHeight: () => {
      if (textarea.current) textarea.current.style.height = "auto";
    },
  }));

  const canSend = connected && value.trim().length > 0;
  const showMic = !editing && !value.trim();

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (canSend) onSubmit();
      }}
      className="relative shrink-0 bg-surface-2 px-3 py-2.5"
    >
      {(replyTo || editing) && (
        <div className="mb-2 flex items-stretch gap-2 animate-pop-in">
          {replyTo && (
            <div className="min-w-0 flex-1 rounded-lg border-l-4 bg-surface px-3 py-1.5" style={{ borderColor: replyTo.color }}>
              <div
                className="truncate text-[13px] font-semibold"
                style={{ color: `color-mix(in srgb, ${replyTo.color} 72%, var(--color-fg))` }}
              >
                Replying to {replyTo.userId === selfId ? "yourself" : replyTo.name}
              </div>
              <div className="truncate text-sm text-muted">{previewText(replyTo)}</div>
            </div>
          )}
          {editing && (
            <div className="min-w-0 flex-1 rounded-lg border-l-4 border-mint bg-surface px-3 py-1.5">
              <div className="flex items-center gap-1.5 text-[13px] font-semibold text-mint-dark dark:text-mint">
                <Pencil className="h-3.5 w-3.5" /> Edit message
              </div>
              <div className="truncate text-sm text-muted">{editing.text}</div>
            </div>
          )}
          <button
            type="button"
            onClick={editing ? onCancelEdit : onCancelReply}
            className="self-center rounded-full p-2 text-muted hover:bg-surface-3 hover:text-fg"
            aria-label={editing ? "Cancel editing" : "Cancel reply"}
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      )}

      <div className="flex items-end gap-2">
        {recording ? (
          <VoiceRecorderBar
            state={recorder.state}
            elapsed={recorder.elapsed}
            liveLevels={recorder.liveLevels}
            pending={pendingVoiceNote}
            busy={voiceBusy}
            connected={connected}
            onDiscard={discardRecording}
            onPause={pauseRecording}
            onResume={resumeRecording}
            onSend={sendRecording}
          />
        ) : (
          <div className="flex min-w-0 flex-1 items-end rounded-3xl bg-surface">
            <button
              ref={emojiButton}
              type="button"
              onClick={(e) => {
                // Read the element now: React clears e.currentTarget after the handler, and the updater
                // below may run later (when other updates are pending), which used to swallow the click.
                const button = e.currentTarget;
                setEmojiAnchor((cur) => (cur ? null : button));
              }}
              aria-label={emojiAnchor ? "Close emoji picker" : "Open emoji picker"}
              aria-expanded={!!emojiAnchor}
              aria-haspopup="dialog"
              title="Emoji"
              className={`mb-1.5 ml-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition hover:bg-surface-3 hover:text-fg ${
                emojiAnchor ? "text-mint-dark dark:text-mint" : "text-muted"
              }`}
            >
              <Smile className="h-5 w-5" />
            </button>
            <button
              ref={attachButton}
              type="button"
              onClick={() => {
                setEmojiAnchor(null);
                setAttachOpen((o) => !o);
              }}
              disabled={!connected || !!editing}
              aria-label="Attach"
              aria-haspopup="menu"
              aria-expanded={attachOpen}
              title="Attach"
              className={`mb-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition hover:bg-surface-3 hover:text-fg disabled:opacity-40 ${
                attachOpen ? "rotate-45 text-mint-dark dark:text-mint" : "text-muted"
              }`}
            >
              <Paperclip className="h-5 w-5 transition-transform" />
            </button>
            <textarea
              ref={textarea}
              value={value}
              rows={1}
              maxLength={MAX_TEXT}
              placeholder={connected ? (editing ? "Edit your message" : "Type a message") : "Reconnecting…"}
              aria-label="Message"
              onChange={(e) => {
                onChange(e.target.value);
                resize(e.target);
              }}
              onPaste={(e) => {
                const file = Array.from(e.clipboardData.files).find((f) => /^(image|video)\//.test(f.type));
                if (file && !editing) {
                  e.preventDefault();
                  onAttach(file);
                }
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  if (canSend) onSubmit();
                } else if (e.key === "Escape" && (editing || replyTo)) {
                  e.preventDefault();
                  if (editing) onCancelEdit();
                  else onCancelReply();
                } else if (e.key === "ArrowUp" && !value && !editing) {
                  e.preventDefault();
                  onEditLast();
                }
              }}
              className="scrollbar-thin max-h-[140px] min-h-[44px] min-w-0 flex-1 resize-none bg-transparent py-2.5 pr-4 pl-1 text-[15px] leading-snug text-fg outline-none placeholder:text-muted"
            />
          </div>
        )}

        {recording ? null : showMic ? (
          <button
            type="button"
            onClick={startRecording}
            disabled={!connected}
            aria-label="Record a voice message"
            title="Record a voice message"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-mint-dark text-white transition select-none hover:bg-pine disabled:bg-muted/40"
          >
            <Mic className="h-5 w-5" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!canSend}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-mint-dark text-white transition hover:bg-pine disabled:bg-muted/40"
            aria-label={editing ? "Save edit" : "Send"}
          >
            {editing ? <Check className="h-5 w-5" /> : <SendHorizontal className="h-5 w-5" />}
          </button>
        )}
      </div>
      {attachOpen && !recording && (
        <AttachMenu
          toggle={attachButton}
          onClose={() => setAttachOpen(false)}
          onSelect={(option) => {
            setAttachOpen(false);
            onAttachOption(option); // synchronous, so file pickers open within the click
          }}
        />
      )}
      {emojiAnchor && !recording && (
        <EmojiPopover
          anchor={emojiAnchor}
          align="start"
          label="Emoji picker"
          ignore={emojiButton}
          onPick={insertEmoji}
          stickers={stickers}
          onSticker={(id) => {
            setEmojiAnchor(null);
            onSticker(id);
          }}
          favorites={favorites}
          onFavorite={(id) => {
            setEmojiAnchor(null);
            onFavoriteSticker(id);
          }}
          onRemoveFavorite={async (id) => {
            await removeFavorite(id);
            onNotice("Removed from Favorites");
          }}
          onClose={() => setEmojiAnchor(null)}
        />
      )}
    </form>
  );
});

export default Composer;
