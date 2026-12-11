"use client";

import { useState } from "react";
import {
  BarChart3,
  CalendarPlus,
  Check,
  CircleHelp,
  Copy,
  Link2,
  MapPin,
  MessageCircle,
  X,
} from "lucide-react";
import type { ChatEvent, ContactCard, Poll, Rsvp } from "@/lib/types";

// ---------------------------------------------------------------- Contact

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[\d\s().-]{5,}$/;

/** sms:/mailto: link for phone numbers and emails; handles get an in-chat mention instead. */
export function contactAction(handle: string): { href: string } | { mention: string } {
  if (EMAIL.test(handle)) return { href: `mailto:${handle}` };
  if (PHONE.test(handle)) return { href: `sms:${handle.replace(/[^\d+]/g, "")}` };
  return { mention: handle.startsWith("@") ? handle : `@${handle}` };
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

export function ContactCardBubble({
  contact,
  onCopy,
  onMention,
}: {
  contact: ContactCard;
  onCopy: (text: string) => void;
  onMention: (text: string) => void;
}) {
  const action = contactAction(contact.handle);
  const btn =
    "flex flex-1 items-center justify-center gap-1.5 py-2.5 text-sm font-semibold text-mint-dark transition hover:bg-quote dark:text-mint";
  return (
    <div className="w-[15.5rem] overflow-hidden rounded-md bg-quote sm:w-[17rem]" onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center gap-3 p-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#009de2] text-sm font-bold text-white">
          {initials(contact.name) || "?"}
        </span>
        <div className="min-w-0">
          <div className="truncate font-semibold text-fg" title={contact.name}>
            {contact.name}
          </div>
          <div className="truncate text-sm text-muted" title={contact.handle}>
            {contact.handle}
          </div>
        </div>
      </div>
      <div className="flex divide-x divide-line border-t border-line">
        {"href" in action ? (
          <a href={action.href} className={btn}>
            <MessageCircle className="h-4 w-4" /> Message
          </a>
        ) : (
          <button type="button" className={btn} onClick={() => onMention(action.mention)} title="Mention them in this chat">
            <MessageCircle className="h-4 w-4" /> Message
          </button>
        )}
        <button type="button" className={btn} onClick={() => onCopy(contact.handle)}>
          <Copy className="h-4 w-4" /> Copy
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Poll

export function PollCard({
  poll,
  selfId,
  nameOf,
  disabled,
  onVote,
}: {
  poll: Poll;
  selfId: string;
  nameOf: (id: string) => string;
  disabled: boolean;
  onVote: (optionIds: string[]) => void;
}) {
  const [showVoters, setShowVoters] = useState(false);
  const mine = poll.options.filter((o) => o.votes.includes(selfId)).map((o) => o.id);
  const voters = new Set(poll.options.flatMap((o) => o.votes));
  const total = voters.size;

  function choose(id: string) {
    if (disabled) return;
    if (poll.multiple) onVote(mine.includes(id) ? mine.filter((x) => x !== id) : [...mine, id]);
    else onVote(mine[0] === id ? [] : [id]); // tapping your answer again withdraws it
  }

  return (
    <div className="w-[16rem] py-1 sm:w-[19rem]" onClick={(e) => e.stopPropagation()}>
      <div className="flex items-start gap-2">
        <BarChart3 className="mt-0.5 h-4 w-4 shrink-0 text-[#e0a21a]" aria-hidden />
        <div className="text-[15px] leading-snug font-semibold break-words text-fg">{poll.question}</div>
      </div>
      <div className="mt-0.5 mb-2 pl-6 text-xs text-muted">{poll.multiple ? "Select one or more" : "Select one"}</div>

      <ul className="space-y-2.5" role={poll.multiple ? "group" : "radiogroup"} aria-label={poll.question}>
        {poll.options.map((o) => {
          const selected = mine.includes(o.id);
          const share = total ? o.votes.length / total : 0;
          return (
            <li key={o.id}>
              <button
                type="button"
                role={poll.multiple ? "checkbox" : "radio"}
                aria-checked={selected}
                disabled={disabled}
                onClick={() => choose(o.id)}
                className="group/opt w-full text-left disabled:cursor-default"
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center border-2 transition ${
                      poll.multiple ? "rounded-md" : "rounded-full"
                    } ${selected ? "border-mint-dark bg-mint-dark text-white" : "border-muted/60 group-hover/opt:border-mint-dark"}`}
                  >
                    {selected && <Check className="h-3 w-3" strokeWidth={3.5} />}
                  </span>
                  <span className="min-w-0 flex-1 text-sm break-words text-fg">{o.text}</span>
                  <span className="text-xs font-medium text-muted tabular-nums" title={o.votes.map(nameOf).join(", ")}>
                    {o.votes.length}
                  </span>
                </div>
                <div className="mt-1.5 ml-[30px] h-1.5 overflow-hidden rounded-full bg-muted/20">
                  <div className="h-full rounded-full bg-mint-dark transition-[width] duration-500" style={{ width: `${share * 100}%` }} />
                </div>
                {showVoters && o.votes.length > 0 && (
                  <div className="mt-1 ml-[30px] text-xs text-muted">{o.votes.map(nameOf).join(", ")}</div>
                )}
              </button>
            </li>
          );
        })}
      </ul>

      <div className="mt-3 flex items-center justify-between border-t border-line pt-2 text-xs">
        <span className="text-muted">
          {total} {total === 1 ? "vote" : "votes"}
        </span>
        {total > 0 && (
          <button type="button" onClick={() => setShowVoters((v) => !v)} className="font-semibold text-mint-dark dark:text-mint">
            {showVoters ? "Hide votes" : "View votes"}
          </button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Event

const RSVP_OPTIONS: { id: Rsvp; label: string; Icon: typeof Check }[] = [
  { id: "going", label: "Going", Icon: Check },
  { id: "maybe", label: "Maybe", Icon: CircleHelp },
  { id: "no", label: "Can't go", Icon: X },
];

/** One-event .ics file so people can add it to their calendar app. */
function downloadIcs(event: ChatEvent) {
  const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const esc = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, "\\n");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//RoomChat//EN",
    "BEGIN:VEVENT",
    `UID:${event.startsAt}-${Math.random().toString(36).slice(2)}@roomchat`,
    `DTSTAMP:${stamp(Date.now())}`,
    `DTSTART:${stamp(event.startsAt)}`,
    `DTEND:${stamp(event.startsAt + 60 * 60_000)}`,
    `SUMMARY:${esc(event.title)}`,
    event.description && `DESCRIPTION:${esc(event.description)}`,
    event.location && `LOCATION:${esc(event.location)}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].filter(Boolean);
  const url = URL.createObjectURL(new Blob([lines.join("\r\n")], { type: "text/calendar" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${event.title.replace(/[^\w\- ]+/g, "").trim() || "event"}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function EventCard({
  event,
  selfId,
  nameOf,
  disabled,
  onRsvp,
}: {
  event: ChatEvent;
  selfId: string;
  nameOf: (id: string) => string;
  disabled: boolean;
  onRsvp: (status: Rsvp | null) => void;
}) {
  const start = new Date(event.startsAt);
  const past = event.startsAt < Date.now();
  const mine = event.rsvps[selfId] ?? null;
  const byStatus = (s: Rsvp) => Object.entries(event.rsvps).filter(([, v]) => v === s).map(([uid]) => nameOf(uid));
  const going = byStatus("going");

  return (
    <div className="w-[16rem] sm:w-[19rem]" onClick={(e) => e.stopPropagation()}>
      <div className="flex gap-3 rounded-md bg-quote p-3">
        <div className="flex w-12 shrink-0 flex-col overflow-hidden rounded-lg bg-surface text-center shadow-sm">
          <span className="bg-[#f0466a] py-0.5 text-[10px] font-bold tracking-wider text-white uppercase">
            {start.toLocaleDateString(undefined, { month: "short" })}
          </span>
          <span className="py-1 text-xl leading-none font-bold text-fg">{start.getDate()}</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-semibold break-words text-fg">{event.title}</div>
          <div className={`text-sm ${past ? "text-muted line-through" : "text-[#f0466a]"}`}>
            {start.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })} ·{" "}
            {start.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
          </div>
          {past && <div className="text-xs text-muted">This event has passed</div>}
          {event.location &&
            (event.link ? (
              <a
                href={event.link}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="mt-1 flex items-center gap-1 text-sm text-sky-600 hover:underline dark:text-sky-400"
              >
                <Link2 className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">{event.location}</span>
              </a>
            ) : (
              <div className="mt-1 flex items-center gap-1 text-sm text-muted">
                <MapPin className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">{event.location}</span>
              </div>
            ))}
        </div>
      </div>

      {event.description && <p className="mt-2 px-0.5 text-sm whitespace-pre-wrap break-words text-fg">{event.description}</p>}

      <div className="mt-2 flex items-center justify-between px-0.5 text-xs text-muted">
        <span title={going.join(", ")}>
          {going.length} going · {byStatus("maybe").length} maybe · {byStatus("no").length} can&apos;t go
        </span>
        <button
          type="button"
          onClick={() => downloadIcs(event)}
          className="inline-flex items-center gap-1 font-semibold text-mint-dark dark:text-mint"
          title="Add to calendar (.ics)"
        >
          <CalendarPlus className="h-3.5 w-3.5" /> Add
        </button>
      </div>

      <div className="mt-2 grid grid-cols-3 gap-1.5" role="group" aria-label="RSVP">
        {RSVP_OPTIONS.map(({ id, label, Icon }) => {
          const active = mine === id;
          const names = byStatus(id);
          return (
            <button
              key={id}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              title={names.length ? names.join(", ") : label}
              onClick={() => onRsvp(active ? null : id)}
              className={`flex items-center justify-center gap-1 rounded-lg border py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
                active
                  ? id === "no"
                    ? "border-rose-500 bg-rose-500 text-white"
                    : id === "maybe"
                      ? "border-amber-500 bg-amber-500 text-white"
                      : "border-mint-dark bg-mint-dark text-white"
                  : "border-line text-fg hover:bg-quote"
              }`}
            >
              <Icon className="h-3.5 w-3.5" /> {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
