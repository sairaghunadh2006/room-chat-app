"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowDown } from "lucide-react";
import Avatar from "./Avatar";
import MessageBubble, { type BubbleActions, type PopoverKind, type Quote } from "./MessageBubble";
import EmojiPopover from "./EmojiPopover";
import { receiptFor } from "@/lib/receipts";
import { mediaUrl } from "@/lib/media";
import { previewText } from "@/lib/messagePreview";
import type { ViewOnceAccess } from "./MediaContent";
import type { ChatMessage, Participant, UserMessage } from "@/lib/types";

const GROUP_GAP_MS = 5 * 60_000;

function dayKey(ts: number) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function dayLabel(ts: number) {
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (dayKey(ts) === dayKey(today.getTime())) return "Today";
  if (dayKey(ts) === dayKey(yesterday.getTime())) return "Yesterday";
  return new Date(ts).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
}

export type MessageHandlers = Omit<BubbleActions, "onActivate" | "onOpenPopover" | "onJump">;

type Props = {
  messages: ChatMessage[];
  participants: Participant[];
  selfId: string;
  typing: Participant[];
  handlers: MessageHandlers;
};

export default function MessageList({ messages, participants, selfId, typing, handlers }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const lastCount = useRef(0);
  const [showJump, setShowJump] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  // `rect` anchors the full emoji picker (its "+" button unmounts once the picker opens).
  const [popover, setPopover] = useState<{ id: string; kind: PopoverKind; below: boolean; rect: DOMRect } | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);

  function onScroll() {
    const el = scroller.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    stickToBottom.current = nearBottom;
    if (nearBottom) setShowJump(false);
  }

  function scrollToBottom(smooth = false) {
    const el = scroller.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  }

  // Follow new messages when already at the bottom or when we sent one; otherwise offer a jump button.
  useLayoutEffect(() => {
    const added = messages.length > lastCount.current;
    const first = lastCount.current === 0;
    lastCount.current = messages.length;
    if (!added) return;
    const last = messages[messages.length - 1];
    const mine = last?.type === "user" && last.userId === selfId;
    if (first || mine || stickToBottom.current) {
      scrollToBottom(!first);
      stickToBottom.current = true;
    } else {
      setShowJump(true);
    }
  }, [messages, selfId]);

  // Keep the typing bubble in view if we're at the bottom.
  useLayoutEffect(() => {
    if (typing.length && stickToBottom.current) scrollToBottom(true);
  }, [typing.length]);

  // Keep the bottom in view when the viewport resizes (e.g. mobile keyboard).
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => stickToBottom.current && scrollToBottom());
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Close popovers / the tapped toolbar on outside click or Escape.
  useEffect(() => {
    if (!activeId && !popover) return;
    const onDown = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest("[data-msg-ui]")) {
        setPopover(null);
        setActiveId(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPopover(null);
        setActiveId(null);
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [activeId, popover]);

  // Latest handlers in a ref so the actions object (and memoized bubbles) stay stable.
  const handlersRef = useRef(handlers);
  useLayoutEffect(() => {
    handlersRef.current = handlers;
  });

  const jumpTo = useCallback((id: string) => {
    const el = scroller.current?.querySelector<HTMLElement>(`[data-mid="${CSS.escape(id)}"]`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setFlashId(null);
    requestAnimationFrame(() => setFlashId(id));
    setTimeout(() => setFlashId((cur) => (cur === id ? null : cur)), 1500);
  }, []);

  const actions = useMemo<BubbleActions>(() => {
    const close = () => {
      setPopover(null);
      setActiveId(null);
    };
    return {
      onActivate: (id) => setActiveId((cur) => (cur === id ? null : id)),
      onOpenPopover: (id, kind, anchor) => {
        // Flip below the bubble when there isn't room above it inside the scroller.
        const box = scroller.current?.getBoundingClientRect();
        const rect = anchor.getBoundingClientRect();
        const needed = kind === "react" ? 70 : 230;
        const below = box ? rect.top - box.top < needed : false;
        setActiveId(id);
        const anchorRect = anchor.getBoundingClientRect();
        setPopover((cur) => (cur && cur.id === id && cur.kind === kind ? null : { id, kind, below, rect: anchorRect }));
      },
      onReact: (m, e) => {
        close();
        handlersRef.current.onReact(m, e);
      },
      onReply: (m) => {
        close();
        handlersRef.current.onReply(m);
      },
      onEdit: (m) => {
        close();
        handlersRef.current.onEdit(m);
      },
      onDelete: (m) => {
        close();
        handlersRef.current.onDelete(m);
      },
      onCopy: (m) => {
        close();
        handlersRef.current.onCopy(m);
      },
      onRetry: (m) => handlersRef.current.onRetry(m),
      onOpenImage: (url, filename) => handlersRef.current.onOpenImage(url, filename),
      onVote: (m, ids) => handlersRef.current.onVote(m, ids),
      onRsvp: (m, status) => handlersRef.current.onRsvp(m, status),
      onCopyText: (text) => handlersRef.current.onCopyText(text),
      onToggleFavorite: (m) => {
        close();
        handlersRef.current.onToggleFavorite(m);
      },
      onMention: (m, text) => {
        close();
        handlersRef.current.onMention(m, text);
      },
      onOpenViewOnce: (m) => {
        close();
        handlersRef.current.onOpenViewOnce(m);
      },
      onJump: jumpTo,
    };
  }, [jumpTo]);

  const byId = useMemo(() => {
    const map = new Map<string, UserMessage>();
    for (const m of messages) if (m.type === "user") map.set(m.id, m);
    return map;
  }, [messages]);

  const names = useMemo(() => new Map(participants.map((p) => [p.id, p.name])), [participants]);
  const nameOf = useCallback(
    (uid: string) => (uid === selfId ? "You" : names.get(uid) ?? "Someone who left"),
    [names, selfId],
  );

  function quoteFor(m: UserMessage): Quote | null {
    if (!m.replyTo) return null;
    // Prefer the live original, so edits and deletions show up in quotes too.
    const live = byId.get(m.replyTo.id);
    const src = live ?? m.replyTo;
    const deleted = Boolean(live?.deleted);
    const liveMedia = live && !deleted ? live.media : null;
    const thumb =
      liveMedia && liveMedia.kind === "image" && !liveMedia.viewOnce ? liveMedia.localUrl ?? mediaUrl(liveMedia.id) : null;
    return {
      id: m.replyTo.id,
      name: src.name,
      color: src.color,
      text: deleted ? "This message was deleted" : live ? previewText(live) : src.text,
      deleted,
      mine: src.userId === selfId,
      thumb,
    };
  }

  const joinedAt = useMemo(() => new Map(participants.map((p) => [p.id, p.joinedAt])), [participants]);

  /** What this viewer can do with someone else's view-once photo. */
  function viewOnceAccessFor(m: UserMessage): ViewOnceAccess {
    const media = m.media;
    if (!media?.viewOnce) return "unavailable";
    if (media.openedBy.includes(selfId)) return "opened";
    const mine = joinedAt.get(selfId);
    // Only people who were here when it was sent can open it.
    if (media.expired || mine === undefined || mine > m.ts) return "unavailable";
    return "can-open";
  }

  const typingLabel =
    typing.length === 1
      ? `${typing[0].name} is typing`
      : typing.length === 2
        ? `${typing[0].name} and ${typing[1].name} are typing`
        : `${typing.length} people are typing`;

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={scroller}
        onScroll={onScroll}
        className="chat-wall scrollbar-thin h-full overflow-x-hidden overflow-y-auto px-3 pt-4 pb-6 sm:px-[6%]"
        role="log"
        aria-live="polite"
        aria-label="Messages"
      >
        {messages.length === 0 && (
          <div className="mx-auto mt-10 max-w-xs rounded-xl bg-[#fff5c4] px-4 py-3 text-center text-sm text-slate-700 shadow-sm dark:bg-[#182229] dark:text-[#ffd279]">
            No messages yet. Say hi 👋
          </div>
        )}

        {messages.map((m, i) => {
          const prev = messages[i - 1];
          const newDay = !prev || dayKey(prev.ts) !== dayKey(m.ts);

          const separator = newDay ? (
            <div className="my-3 flex justify-center">
              <span className="rounded-lg bg-pill px-3 py-1 text-xs font-medium text-muted shadow-sm">{dayLabel(m.ts)}</span>
            </div>
          ) : null;

          if (m.type === "system") {
            return (
              <div key={m.id}>
                {separator}
                <div className="my-2 flex justify-center">
                  <span className="rounded-lg bg-system px-3 py-1 text-center text-xs text-muted shadow-sm">{m.text}</span>
                </div>
              </div>
            );
          }

          const mine = m.userId === selfId;
          const first =
            newDay || !prev || prev.type !== "user" || prev.userId !== m.userId || m.ts - prev.ts > GROUP_GAP_MS;

          return (
            <div key={m.id}>
              {separator}
              <MessageBubble
                m={m}
                selfId={selfId}
                mine={mine}
                first={first}
                quote={quoteFor(m)}
                receipt={mine && !m.status ? receiptFor(m, participants, selfId) : null}
                nameOf={nameOf}
                active={activeId === m.id}
                popover={popover?.id === m.id ? popover.kind : null}
                popoverBelow={popover?.id === m.id ? popover.below : false}
                flash={flashId === m.id}
                viewOnceAccess={mine ? "unavailable" : viewOnceAccessFor(m)}
                openedByNames={m.media?.viewOnce ? m.media.openedBy.map(nameOf) : []}
                actions={actions}
              />
            </div>
          );
        })}

        {typing.length > 0 && (
          <div className="mt-3 flex items-end gap-2 animate-pop-in" aria-label={typingLabel}>
            <div className="flex w-8 shrink-0 justify-center">
              <Avatar emoji={typing[0].emoji} color={typing[0].color} size="sm" />
            </div>
            <div className="bubble-tail-in relative rounded-lg rounded-tl-none bg-bubble-in px-3.5 py-3 shadow-sm">
              <span className="flex items-center gap-1" aria-hidden>
                <span className="typing-dot h-2 w-2 rounded-full bg-muted" />
                <span className="typing-dot h-2 w-2 rounded-full bg-muted" />
                <span className="typing-dot h-2 w-2 rounded-full bg-muted" />
              </span>
            </div>
            {typing.length > 1 && <span className="mb-1 text-xs text-muted">{typingLabel}…</span>}
          </div>
        )}
      </div>

      {popover?.kind === "picker" &&
        (() => {
          const target = byId.get(popover.id);
          if (!target || target.deleted || target.status) return null;
          return (
            <EmojiPopover
              anchor={popover.rect}
              align={target.userId === selfId ? "end" : "start"}
              label="Choose a reaction"
              onPick={(emoji) => actions.onReact(target, emoji)}
              onClose={() => {
                setPopover(null);
                setActiveId(null);
              }}
            />
          );
        })()}

      {showJump && (
        <button
          onClick={() => scrollToBottom(true)}
          className="absolute right-4 bottom-4 inline-flex items-center gap-1.5 rounded-full bg-surface px-3 py-2 text-sm font-medium text-fg shadow-lg transition hover:bg-surface-2"
        >
          <ArrowDown className="h-4 w-4" /> New messages
        </button>
      )}
    </div>
  );
}
