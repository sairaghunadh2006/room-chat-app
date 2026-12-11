"use client";

import { memo } from "react";
import {
  AlertCircle,
  Ban,
  Check,
  CheckCheck,
  ChevronDown,
  Clock,
  Copy,
  Pencil,
  Reply,
  Plus,
  SmilePlus,
  Star,
  Trash2,
} from "lucide-react";
import Avatar from "./Avatar";
import MediaContent, { type ViewOnceAccess } from "./MediaContent";
import { ContactCardBubble, EventCard, PollCard } from "./CardBubbles";
import chatConfig from "@/lib/chat-config.json";
import { useIsFavorite } from "@/lib/favoriteStickers";
import type { Receipt } from "@/lib/receipts";
import type { Rsvp, UserMessage } from "@/lib/types";

export const REACTIONS: string[] = chatConfig.reactions;
export const EDIT_WINDOW_MS: number = chatConfig.editWindowMs;

export type Quote = { id: string; name: string; color: string; text: string; deleted: boolean; mine: boolean; thumb: string | null };
/** react = quick bar, picker = full emoji picker, menu = actions. */
export type PopoverKind = "react" | "picker" | "menu";

export type BubbleActions = {
  onActivate: (id: string | null) => void;
  onOpenPopover: (id: string, kind: PopoverKind, anchor: HTMLElement) => void;
  onReact: (m: UserMessage, emoji: string) => void;
  onReply: (m: UserMessage) => void;
  onEdit: (m: UserMessage) => void;
  onDelete: (m: UserMessage) => void;
  onCopy: (m: UserMessage) => void;
  onRetry: (m: UserMessage) => void;
  onJump: (id: string) => void;
  onOpenImage: (url: string, filename: string) => void;
  onOpenViewOnce: (m: UserMessage) => void;
  onVote: (m: UserMessage, optionIds: string[]) => void;
  onRsvp: (m: UserMessage, status: Rsvp | null) => void;
  onCopyText: (text: string) => void;
  /** "Message" on a contact card with a handle: reply to the card, mentioning them. */
  onMention: (m: UserMessage, text: string) => void;
  /** Star on a sticker: add it to (or remove it from) this browser's Favorites. */
  onToggleFavorite: (m: UserMessage) => void;
};

type Props = {
  m: UserMessage;
  selfId: string;
  mine: boolean;
  first: boolean;
  quote: Quote | null;
  receipt: Receipt | null;
  nameOf: (userId: string) => string;
  active: boolean;
  popover: PopoverKind | null;
  popoverBelow: boolean;
  flash: boolean;
  viewOnceAccess: ViewOnceAccess;
  openedByNames: string[];
  actions: BubbleActions;
};

function timeLabel(ts: number) {
  return new Date(ts).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/** Name colors are mixed toward the text color so they stay readable in both themes. */
function nameColor(color: string) {
  return `color-mix(in srgb, ${color} 72%, var(--color-fg))`;
}

function MessageBubble({
  m,
  selfId,
  mine,
  first,
  quote,
  receipt,
  nameOf,
  active,
  popover,
  popoverBelow,
  flash,
  viewOnceAccess,
  openedByNames,
  actions,
}: Props) {
  const local = Boolean(m.status); // pending/failed: not on the server yet
  const canInteract = !local && !m.deleted;
  const media = m.deleted ? null : m.media;
  const structured = !m.deleted && Boolean(m.contact || m.poll || m.event);
  const canEdit = mine && canInteract && !media && !structured && Date.now() - m.ts < EDIT_WINDOW_MS;
  // Photos/videos without a caption show the time over the picture, WhatsApp style.
  const visual = media && !media.viewOnce && (media.kind === "image" || media.kind === "video");
  // Stickers float without a bubble.
  const sticker = media?.kind === "sticker";
  const timeOverlay = (visual && !m.text) || sticker;
  const favorite = useIsFavorite(sticker ? media?.id : null);
  // Anyone's sticker can be favorited once it's on the server (and still there).
  const canFavorite = sticker && canInteract && !media?.expired;
  const favoriteLabel = favorite ? "Remove from Favorites" : "Add to Favorites";
  // In a photo/video bubble only the media sets the width; name, quote and caption wrap to it.
  const followWidth = visual ? "w-0 min-w-full" : "";
  const myReaction = m.reactions[selfId] ?? null;

  // Group reactions: most popular first.
  const counts = new Map<string, number>();
  for (const e of Object.values(m.reactions)) counts.set(e, (counts.get(e) ?? 0) + 1);
  const ordered = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const totalReactions = Object.keys(m.reactions).length;
  const reactionTitle = Object.entries(m.reactions)
    .map(([uid, e]) => `${nameOf(uid)} ${e}`)
    .join("\n");

  const edited = Boolean(m.editedAt) && !m.deleted;
  const spacerRem = (mine ? 4.75 : 3.5) + (edited ? 2.75 : 0);

  const toolbarVisible = active || popover !== null;
  const toolBtn =
    "flex h-8 w-8 items-center justify-center rounded-full bg-surface/90 text-muted shadow-sm ring-1 ring-line transition hover:bg-surface hover:text-fg";

  return (
    <div
      data-mid={m.id}
      className={`group flex animate-pop-in ${mine ? "justify-end" : "justify-start"} ${first ? "mt-3" : "mt-0.5"} ${
        totalReactions ? "mb-4" : ""
      }`}
    >
      {!mine && <div className="mr-2 w-8 shrink-0">{first && <Avatar emoji={m.emoji} color={m.color} size="sm" />}</div>}

      <div
        data-msg-ui
        className={`relative flex max-w-[88%] min-w-0 items-center gap-1.5 sm:max-w-[70%] ${mine ? "flex-row-reverse" : ""}`}
      >
        {/* Bubble */}
        <div
          onClick={() => canInteract && actions.onActivate(m.id)}
          onDoubleClick={() => {
            if (!canInteract) return;
            window.getSelection()?.removeAllRanges();
            actions.onReact(m, "❤️");
          }}
          className={`relative min-w-0 rounded-lg ${visual ? "w-fit max-w-[330px]" : ""} ${
            sticker
              ? "p-0"
              : `${visual ? "p-1" : "px-2.5 pt-1.5 pb-2"} shadow-[0_1px_0.5px_rgba(11,20,26,0.13)] ${
                  mine ? "bg-bubble-out" : "bg-bubble-in"
                } ${first ? (mine ? "bubble-tail-out rounded-tr-none" : "bubble-tail-in rounded-tl-none") : ""}`
          } ${flash ? "flash" : ""}`}
        >
          {!mine && first && (
            <div
              className={`mb-0.5 text-[13px] font-semibold ${visual ? `px-1.5 pt-0.5 ${followWidth}` : ""} ${
                sticker ? "inline-block rounded-md bg-bubble-in px-2 py-0.5 shadow-sm" : ""
              }`}
              style={{ color: nameColor(m.color) }}
            >
              {m.name}
            </div>
          )}

          {quote && !m.deleted && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                actions.onJump(quote.id);
              }}
              className={`mb-1 flex min-w-0 items-stretch overflow-hidden rounded-md border-l-4 text-left ${followWidth || "w-full"} ${
                sticker ? "max-w-[12rem] bg-bubble-in shadow-sm" : "bg-quote"
              }`}
              style={{ borderColor: quote.color }}
            >
              <span className="min-w-0 flex-1 px-2 py-1">
                <span className="block truncate text-[12.5px] font-semibold" style={{ color: nameColor(quote.color) }}>
                  {quote.mine ? "You" : quote.name}
                </span>
                <span className={`line-clamp-2 text-[13px] text-muted ${quote.deleted ? "italic" : ""}`}>{quote.text}</span>
              </span>
              {quote.thumb && (
                // eslint-disable-next-line @next/next/no-img-element -- thumbnail of an uploaded photo
                <img src={quote.thumb} alt="" className="h-12 w-12 shrink-0 object-cover" draggable={false} />
              )}
            </button>
          )}

          {m.deleted ? (
            <span className="inline-flex items-center gap-1.5 text-[14.5px] text-muted italic">
              <Ban className="h-4 w-4" /> {mine ? "You deleted this message" : "This message was deleted"}
            </span>
          ) : (
            <>
              {media && (
                <MediaContent
                  m={m}
                  mine={mine}
                  viewOnceAccess={viewOnceAccess}
                  openedByNames={openedByNames}
                  onOpenImage={actions.onOpenImage}
                  onOpenViewOnce={actions.onOpenViewOnce}
                />
              )}
              {m.contact && (
                <ContactCardBubble
                  contact={m.contact}
                  onCopy={actions.onCopyText}
                  onMention={(text) => actions.onMention(m, text)}
                />
              )}
              {m.poll && (
                <PollCard
                  poll={m.poll}
                  selfId={selfId}
                  nameOf={nameOf}
                  disabled={local}
                  onVote={(ids) => actions.onVote(m, ids)}
                />
              )}
              {m.event && (
                <EventCard
                  event={m.event}
                  selfId={selfId}
                  nameOf={nameOf}
                  disabled={local}
                  onRsvp={(status) => actions.onRsvp(m, status)}
                />
              )}
              {m.text && (
                <span
                  className={`text-[15px] leading-snug break-words whitespace-pre-wrap text-fg ${
                    visual ? `mt-1 block px-1.5 pb-1.5 ${followWidth}` : ""
                  }`}
                >
                  {m.text}
                  {visual && <span className="inline-block" style={{ width: `${spacerRem}rem` }} aria-hidden />}
                </span>
              )}
            </>
          )}
          {/* Spacer so the timestamp never overlaps the last line of text (or sits under a voice note). */}
          {!visual &&
            !sticker &&
            (media || structured ? (
              <span className="block h-3" aria-hidden />
            ) : (
              <span className="inline-block" style={{ width: `${spacerRem}rem` }} aria-hidden />
            ))}

          <span
            className={`absolute inline-flex items-center gap-1 text-[11px] ${
              timeOverlay
                ? `rounded-full bg-black/40 px-1.5 py-0.5 text-white ${sticker ? "right-1 bottom-1" : "right-2.5 bottom-2.5"}`
                : `right-2 bottom-1 ${mine ? "text-muted dark:text-white/60" : "text-muted"}`
            }`}
          >
            {edited && <span className="italic">edited</span>}
            <time dateTime={new Date(m.ts).toISOString()}>{timeLabel(m.ts)}</time>
            {mine && !m.deleted && <Ticks m={m} receipt={receipt} onRetry={actions.onRetry} />}
          </span>

          {/* Reactions */}
          {totalReactions > 0 && (
            <button
              type="button"
              data-msg-ui
              title={reactionTitle}
              onClick={(e) => {
                e.stopPropagation();
                actions.onOpenPopover(m.id, "react", e.currentTarget);
              }}
              className={`absolute -bottom-4 inline-flex items-center gap-0.5 rounded-full border border-line bg-pill px-1.5 py-0.5 text-[13px] leading-none shadow-sm ${
                mine ? "right-2" : "left-2"
              } ${myReaction ? "ring-1 ring-mint/60" : ""}`}
              aria-label={`Reactions: ${reactionTitle.replace(/\n/g, ", ")}`}
            >
              {ordered.slice(0, 3).map(([e]) => (
                <span key={e}>{e}</span>
              ))}
              {totalReactions > 1 && <span className="ml-0.5 text-[11px] text-muted">{totalReactions}</span>}
            </button>
          )}
        </div>

        {/* Hover / tap toolbar */}
        {!local && (
          <div
            className={`flex shrink-0 items-center gap-1 transition-opacity ${
              toolbarVisible ? "opacity-100" : "pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100"
            } ${mine ? "flex-row-reverse" : ""}`}
          >
            {canInteract && (
              <>
                <button
                  type="button"
                  className={toolBtn}
                  aria-label="React"
                  title="React"
                  onClick={(e) => actions.onOpenPopover(m.id, "react", e.currentTarget)}
                >
                  <SmilePlus className="h-4 w-4" />
                </button>
                <button type="button" className={toolBtn} aria-label="Reply" title="Reply" onClick={() => actions.onReply(m)}>
                  <Reply className="h-4 w-4" />
                </button>
              </>
            )}
            {canFavorite && (
              <button
                type="button"
                className={`${toolBtn} ${favorite ? "text-amber-500 hover:text-amber-600" : ""}`}
                aria-label={favoriteLabel}
                aria-pressed={favorite}
                title={favoriteLabel}
                onClick={() => actions.onToggleFavorite(m)}
              >
                <Star className={`h-4 w-4 ${favorite ? "fill-current" : ""}`} />
              </button>
            )}
            <button
              type="button"
              className={toolBtn}
              aria-label="More actions"
              title="More"
              onClick={(e) => actions.onOpenPopover(m.id, "menu", e.currentTarget)}
            >
              <ChevronDown className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Reaction picker */}
        {popover === "react" && canInteract && (
          <div
            role="menu"
            aria-label="Pick a reaction"
            className={`absolute z-30 flex animate-pop-in items-center gap-0.5 rounded-full border border-line bg-popover p-1 shadow-xl ${
              popoverBelow ? "top-full mt-2" : "bottom-full mb-2"
            } ${mine ? "right-0" : "left-0"}`}
          >
            {REACTIONS.map((e) => (
              <button
                key={e}
                type="button"
                role="menuitemradio"
                aria-checked={myReaction === e}
                aria-label={`React ${e}`}
                onClick={() => actions.onReact(m, e)}
                className={`flex h-9 w-9 items-center justify-center rounded-full text-[20px] transition hover:scale-125 hover:bg-surface-3 sm:h-10 sm:w-10 sm:text-[22px] ${
                  myReaction === e ? "bg-surface-3 ring-2 ring-mint/70" : ""
                }`}
              >
                {e}
              </button>
            ))}
            {/* A reaction picked from the full picker shows here too, so one click removes it. */}
            {myReaction && !REACTIONS.includes(myReaction) && (
              <button
                type="button"
                role="menuitemradio"
                aria-checked
                aria-label={`Remove reaction ${myReaction}`}
                title="Your reaction (click to remove)"
                onClick={() => actions.onReact(m, myReaction)}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-surface-3 text-[20px] ring-2 ring-mint/70 transition hover:scale-125 sm:h-10 sm:w-10 sm:text-[22px]"
              >
                {myReaction}
              </button>
            )}
            <span className="mx-0.5 h-6 w-px bg-line" aria-hidden />
            <button
              type="button"
              aria-label="More reactions"
              title="More reactions"
              onClick={(e) => actions.onOpenPopover(m.id, "picker", e.currentTarget)}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-surface-2 text-muted transition hover:bg-surface-3 hover:text-fg sm:h-10 sm:w-10"
            >
              <Plus className="h-5 w-5" />
            </button>
          </div>
        )}

        {/* Action menu */}
        {popover === "menu" && (
          <div
            role="menu"
            className={`absolute z-30 w-48 animate-pop-in overflow-hidden rounded-xl border border-line bg-popover py-1 text-sm text-fg shadow-xl ${
              popoverBelow ? "top-full mt-2" : "bottom-full mb-2"
            } ${mine ? "right-0" : "left-0"}`}
          >
            {canInteract && <MenuItem icon={<Reply className="h-4 w-4" />} label="Reply" onClick={() => actions.onReply(m)} />}
            {canInteract && (
              <MenuItem icon={<SmilePlus className="h-4 w-4" />} label="React" onClick={(el) => actions.onOpenPopover(m.id, "react", el)} />
            )}
            {canInteract && m.text && (
              <MenuItem icon={<Copy className="h-4 w-4" />} label="Copy text" onClick={() => actions.onCopy(m)} />
            )}
            {canFavorite && (
              <MenuItem
                icon={<Star className={`h-4 w-4 ${favorite ? "fill-current text-amber-500" : ""}`} />}
                label={favoriteLabel}
                onClick={() => actions.onToggleFavorite(m)}
              />
            )}
            {canEdit && <MenuItem icon={<Pencil className="h-4 w-4" />} label="Edit" onClick={() => actions.onEdit(m)} />}
            <MenuItem icon={<Trash2 className="h-4 w-4" />} label="Delete" danger onClick={() => actions.onDelete(m)} />
          </div>
        )}
      </div>
    </div>
  );
}

function MenuItem({
  icon,
  label,
  onClick,
  danger,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: (el: HTMLElement) => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={(e) => onClick(e.currentTarget)}
      className={`flex w-full items-center gap-3 px-3.5 py-2 text-left transition hover:bg-surface-3 ${
        danger ? "text-rose-600 dark:text-rose-400" : ""
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

function Ticks({ m, receipt, onRetry }: { m: UserMessage; receipt: Receipt | null; onRetry: (m: UserMessage) => void }) {
  if (m.status === "pending") return <Clock className="h-3 w-3" aria-label="Sending" />;
  if (m.status === "failed")
    return (
      <button onClick={() => onRetry(m)} title="Not sent. Tap to retry" className="text-rose-600">
        <AlertCircle className="h-3.5 w-3.5" aria-label="Not sent. Retry" />
      </button>
    );
  const state = receipt?.state ?? "sent";
  if (state === "seen") {
    const who = receipt?.seenBy.join(", ");
    return (
      <span title={`Seen by ${who}`}>
        <CheckCheck className="h-4 w-4 text-seen" aria-label={`Seen by ${who}`} />
      </span>
    );
  }
  if (state === "delivered")
    return (
      <span title="Delivered">
        <CheckCheck className="h-4 w-4" aria-label="Delivered" />
      </span>
    );
  return (
    <span title="Sent">
      <Check className="h-3.5 w-3.5" aria-label="Sent" />
    </span>
  );
}

export default memo(MessageBubble);
