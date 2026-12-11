"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Ban, Bomb, Crown, Loader2, LogIn, MessageCirclePlus, PanelLeftClose, PanelLeftOpen, Plus, Timer, Trash2, UserX, X } from "lucide-react";
import Modal, { fieldClass, labelClass, primaryButton } from "./Modal";
import { useRooms } from "./RoomsProvider";
import { forgetRoom, type GoneReason, type JoinedRoom } from "@/lib/joinedRooms";
import { LIFETIME_OPTIONS } from "@/lib/lifetimeOptions";
import { COLORS, toProfile, type SavedProfile } from "@/lib/profile";
import { request } from "@/lib/socket";
import type { Lifetime } from "@/lib/types";

const COLLAPSE_KEY = "roomchat:listCollapsed";
const CODE_CHARS = /[^ABCDEFGHJKLMNPQRSTUVWXYZ23456789]/g;

const GONE_TEXT: Record<GoneReason, { text: string; icon: typeof Ban }> = {
  expired: { text: "Self-destructed", icon: Bomb },
  deleted: { text: "Deleted by the host", icon: Trash2 },
  kicked: { text: "You were removed", icon: UserX },
  gone: { text: "Room closed", icon: Ban },
  left: { text: "You left", icon: Ban },
};

/** A steady color per room code. */
function roomColor(code: string) {
  let h = 0;
  for (const ch of code) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length];
}

/** 14:05 today, "Yesterday", a weekday this week, else a short date. */
function listTime(ts: number) {
  const d = new Date(ts);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (ts >= startOfToday) return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (ts >= startOfToday - 86_400_000) return "Yesterday";
  if (ts >= startOfToday - 6 * 86_400_000) return d.toLocaleDateString(undefined, { weekday: "long" });
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
}

function RoomBadge({ code, size = "md", dim }: { code: string; size?: "md" | "sm"; dim?: boolean }) {
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-full font-mono font-bold tracking-tight text-white ${
        size === "md" ? "h-12 w-12 text-sm" : "h-10 w-10 text-xs"
      } ${dim ? "opacity-50 grayscale" : ""}`}
      style={{ backgroundColor: roomColor(code) }}
      aria-hidden
    >
      {code.slice(0, 2)}
    </span>
  );
}

function UnreadBadge({ count, className = "" }: { count: number; className?: string }) {
  return (
    <span
      className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-mint px-1.5 text-[11px] font-bold text-ink tabular-nums ${className}`}
      aria-label={`${count} unread message${count === 1 ? "" : "s"}`}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}

/** WhatsApp-style chat list: every room this browser is in, newest activity first. */
export default function RoomSwitcher({ profile }: { profile: SavedProfile }) {
  const { rooms, activeCode, selfId, openRoom, listOpen, setListOpen } = useRooms();
  const [collapsed, setCollapsed] = useState(false);
  const [dialog, setDialog] = useState(false);

  useEffect(() => {
    setCollapsed(localStorage.getItem(COLLAPSE_KEY) === "1");
  }, []);
  const toggleCollapsed = () =>
    setCollapsed((c) => {
      localStorage.setItem(COLLAPSE_KEY, c ? "0" : "1");
      return !c;
    });

  const list = (rail: boolean) => (
    <nav aria-label="Your chats" className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
      {rooms.length === 0 ? (
        !rail && (
          <div className="px-6 py-10 text-center text-sm text-muted">
            No chats yet. Create a room or join one with its code.
          </div>
        )
      ) : (
        <ul>
          {rooms.map((r) => (
            <RoomRow key={r.code} room={r} rail={rail} active={r.code === activeCode} selfId={selfId} onOpen={() => openRoom(r.code)} />
          ))}
        </ul>
      )}
    </nav>
  );

  const header = (rail: boolean, onClose?: () => void) => (
    <>
      <div className={`flex h-16 shrink-0 items-center gap-2 bg-header px-3 text-white ${rail ? "justify-center" : ""}`}>
        {!rail && <h2 className="flex-1 pl-1 text-lg font-semibold">Chats</h2>}
        {onClose ? (
          <button onClick={onClose} className="rounded-full p-2 hover:bg-white/10" aria-label="Close chat list">
            <X className="h-5 w-5" />
          </button>
        ) : (
          <button
            onClick={toggleCollapsed}
            className="rounded-full p-2 hover:bg-white/10"
            aria-label={rail ? "Expand chat list" : "Collapse chat list"}
            title={rail ? "Expand chat list" : "Collapse chat list"}
          >
            {rail ? <PanelLeftOpen className="h-5 w-5" /> : <PanelLeftClose className="h-5 w-5" />}
          </button>
        )}
      </div>
      <div className={`shrink-0 border-b border-line p-2 ${rail ? "flex justify-center" : ""}`}>
        <button
          onClick={() => setDialog(true)}
          className={`flex items-center justify-center gap-2 rounded-xl bg-mint font-semibold text-ink transition hover:bg-mint-dark hover:text-white ${
            rail ? "h-11 w-11" : "h-10 w-full text-sm"
          }`}
          aria-label="Join or create a room"
          title="Join or create a room"
        >
          <Plus className="h-5 w-5" />
          {!rail && "Join / Create Room"}
        </button>
      </div>
    </>
  );

  return (
    <>
      {/* Desktop / tablet: always there, collapsible to a narrow rail */}
      <aside
        className={`hidden shrink-0 flex-col border-r border-line bg-surface transition-[width] duration-200 md:flex ${
          collapsed ? "w-[4.75rem]" : "w-80 lg:w-[22rem]"
        }`}
        aria-label="Chat list"
      >
        {header(collapsed)}
        {list(collapsed)}
      </aside>

      {/* Phone: a drawer over the chat */}
      {listOpen && (
        <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true" aria-label="Chat list">
          <div className="absolute inset-0 bg-black/40" onClick={() => setListOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-[min(22rem,88vw)] flex-col bg-surface shadow-2xl animate-pop-in">
            {header(false, () => setListOpen(false))}
            {list(false)}
          </aside>
        </div>
      )}

      {dialog && <JoinCreateDialog profile={profile} onClose={() => setDialog(false)} />}
    </>
  );
}

function RoomRow({ room, rail, active, selfId, onOpen }: { room: JoinedRoom; rail: boolean; active: boolean; selfId: string; onOpen: () => void }) {
  const s = room.summary;
  const unread = !active && !room.gone ? (s?.unread ?? 0) : 0;
  const gone = room.gone ? GONE_TEXT[room.gone] : null;
  const last = s?.last;
  const who = !last || last.type === "system" ? "" : last.userId === selfId ? "You: " : last.name ? `${last.name}: ` : "";
  const preview = gone ? gone.text : last ? `${who}${last.text}` : "No messages yet";
  const label = `Room ${room.code}${unread ? `, ${unread} unread` : ""}${gone ? `, ${gone.text}` : ""}`;

  if (rail) {
    return (
      <li>
        <button
          onClick={onOpen}
          title={`${room.code} · ${preview}`}
          aria-label={label}
          aria-current={active ? "page" : undefined}
          className={`relative mx-auto my-1 flex rounded-full p-1 transition ${active ? "ring-2 ring-mint" : "hover:bg-surface-3"}`}
        >
          <RoomBadge code={room.code} dim={!!gone} />
          {unread > 0 && <UnreadBadge count={unread} className="absolute -top-0.5 -right-0.5 ring-2 ring-surface" />}
        </button>
      </li>
    );
  }

  return (
    <li className="group/row relative">
      <button
        onClick={onOpen}
        aria-label={label}
        aria-current={active ? "page" : undefined}
        className={`flex w-full items-center gap-3 px-3 py-2.5 text-left transition ${active ? "bg-surface-3" : "hover:bg-surface-2"}`}
      >
        <RoomBadge code={room.code} dim={!!gone} />
        <span className="min-w-0 flex-1 border-b border-line/60 pb-2.5 group-last/row:border-transparent">
          <span className="flex items-baseline gap-2">
            <span className={`flex min-w-0 flex-1 items-center gap-1.5 font-mono font-semibold tracking-wider ${gone ? "text-muted" : "text-fg"}`}>
              {room.code}
              {s && s.hostId === selfId && !gone && <Crown className="h-3.5 w-3.5 shrink-0 text-amber-500" aria-label="You host this room" />}
              {s?.expiresAt && !gone && <Timer className="h-3.5 w-3.5 shrink-0 text-muted" aria-label="Self-destructing room" />}
            </span>
            {last && !gone && (
              <span className={`shrink-0 text-xs ${unread ? "font-semibold text-mint-dark dark:text-mint" : "text-muted"}`}>{listTime(last.ts)}</span>
            )}
          </span>
          <span className="mt-0.5 flex items-center gap-2">
            <span
              className={`min-w-0 flex-1 truncate text-sm ${
                gone ? "flex items-center gap-1 text-rose-600/80 dark:text-rose-400/80" : unread ? "font-medium text-fg" : "text-muted"
              } ${last?.type === "system" || last?.deleted ? "italic" : ""}`}
            >
              {gone && <gone.icon className="h-3.5 w-3.5 shrink-0" />}
              {preview}
            </span>
            {unread > 0 && <UnreadBadge count={unread} />}
          </span>
        </span>
      </button>
      {gone && (
        <button
          onClick={() => forgetRoom(room.code)}
          className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full bg-surface p-1.5 text-muted shadow-sm ring-1 ring-line transition hover:text-rose-500"
          aria-label={`Remove ${room.code} from the list`}
          title="Remove from list"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </li>
  );
}

/** "+ Join / Create Room": enter any code (rejoining an old room restores its history) or start a new one. */
function JoinCreateDialog({ profile, onClose }: { profile: SavedProfile; onClose: () => void }) {
  const router = useRouter();
  const { rooms, openRoom } = useRooms();
  const [tab, setTab] = useState<"join" | "create">("join");
  const [code, setCode] = useState("");
  const [lifetime, setLifetime] = useState<Lifetime>("24h");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function join(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (code.length !== 6) return setError("Room codes are 6 characters.");
    const known = rooms.find((r) => r.code === code && !r.gone);
    if (known) {
      onClose();
      return openRoom(code);
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/rooms/${code}`);
      const data = await res.json().catch(() => ({}));
      if (!data.exists) throw new Error("No room with that code. It may have expired or been deleted.");
      onClose();
      openRoom(code); // the chat view joins it (and explains if it's locked)
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  async function create() {
    setError(null);
    setBusy(true);
    try {
      const res = await request<{ code: string }>("room:create", { profile: toProfile(profile), lifetime });
      if (!res.ok) throw new Error(res.error);
      onClose();
      router.push(`/room/${res.code}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal title="New chat" icon={<MessageCirclePlus className="h-5 w-5 text-mint-dark dark:text-mint" />} onClose={onClose}>
      <div role="tablist" aria-label="Join or create" className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-surface-2 p-1">
        {(["join", "create"] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => {
              setTab(t);
              setError(null);
            }}
            className={`rounded-lg py-2 text-sm font-semibold transition ${tab === t ? "bg-surface text-fg shadow-sm" : "text-muted hover:text-fg"}`}
          >
            {t === "join" ? "Join a room" : "Create a room"}
          </button>
        ))}
      </div>

      {tab === "join" ? (
        <form onSubmit={join}>
          <label htmlFor="join-code" className={labelClass}>
            Room code
          </label>
          <input
            id="join-code"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(CODE_CHARS, "").slice(0, 6))}
            placeholder="ABC234"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            inputMode="text"
            className={`${fieldClass} text-center font-mono text-2xl tracking-[0.4em] uppercase`}
            aria-describedby="join-hint"
          />
          <p id="join-hint" className="mt-2 text-xs text-muted">
            Any room you were in before works too: rejoining brings back its full message history.
          </p>
          {error && (
            <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
              {error}
            </p>
          )}
          <button type="submit" disabled={busy || code.length !== 6} className={`${primaryButton} mt-4 w-full justify-center`}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />} Join room
          </button>
        </form>
      ) : (
        <div>
          <span className={labelClass}>Self-destruct</span>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Self-destruct timer">
            {LIFETIME_OPTIONS.map((o) => (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={lifetime === o.value}
                onClick={() => setLifetime(o.value)}
                className={`flex flex-col items-center gap-1 rounded-xl border px-2 py-3 text-sm transition ${
                  lifetime === o.value ? "border-mint bg-mint/10 font-semibold text-fg" : "border-line text-muted hover:border-muted"
                }`}
              >
                <o.icon className="h-5 w-5" />
                {o.label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted">{LIFETIME_OPTIONS.find((o) => o.value === lifetime)?.hint}</p>
          {error && (
            <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
              {error}
            </p>
          )}
          <button type="button" onClick={create} disabled={busy} className={`${primaryButton} mt-4 w-full justify-center`}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Create room
          </button>
        </div>
      )}
    </Modal>
  );
}
