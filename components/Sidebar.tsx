"use client";

import { useState } from "react";
import { Check, Copy, Crown, Infinity as InfinityIcon, Link2, Lock, LockOpen, Timer, Trash2, UserX, X } from "lucide-react";
import Avatar from "./Avatar";
import { copyText, inviteLink } from "@/lib/clipboard";
import { formatRemaining, LIFETIME_LABELS, useCountdown } from "@/lib/useCountdown";
import type { RoomState } from "@/lib/types";

type Props = {
  room: RoomState;
  selfId: string;
  onToggleLock: () => void;
  onKick: (userId: string) => void;
  /** Host only: close the room for everyone and erase it. */
  onDeleteRoom: () => void;
  onClose?: () => void;
};

export default function Sidebar({ room, selfId, onToggleLock, onKick, onDeleteRoom, onClose }: Props) {
  const isHost = room.hostId === selfId;
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const [confirmKick, setConfirmKick] = useState<string | null>(null);

  async function copy(kind: "code" | "link") {
    if (await copyText(kind === "code" ? room.code : inviteLink(room.code))) {
      setCopied(kind);
      setTimeout(() => setCopied(null), 1500);
    }
  }

  const remaining = useCountdown(room.expiresAt);
  const onlineCount = room.participants.filter((p) => p.online).length;

  return (
    <div className="flex h-full flex-col bg-surface">
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-line px-5">
        <h2 className="font-semibold text-fg">Room info</h2>
        {onClose && (
          <button onClick={onClose} className="rounded-full p-2 text-muted hover:bg-surface-3" aria-label="Close panel">
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      <div className="scrollbar-thin flex-1 overflow-y-auto">
        {/* Invite */}
        <section className="border-b border-line p-5">
          <div className="text-xs font-semibold tracking-wide text-muted uppercase">Room code</div>
          <div className="mt-1 font-mono text-3xl font-bold tracking-[0.2em] text-pine dark:text-mint">{room.code}</div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              onClick={() => copy("code")}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-line px-3 py-2 text-sm font-medium transition hover:bg-surface-2"
            >
              {copied === "code" ? <Check className="h-4 w-4 text-mint-dark" /> : <Copy className="h-4 w-4" />}
              {copied === "code" ? "Copied" : "Code"}
            </button>
            <button
              onClick={() => copy("link")}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-line px-3 py-2 text-sm font-medium transition hover:bg-surface-2"
            >
              {copied === "link" ? <Check className="h-4 w-4 text-mint-dark" /> : <Link2 className="h-4 w-4" />}
              {copied === "link" ? "Copied" : "Invite link"}
            </button>
          </div>
        </section>

        {/* Lifetime */}
        <section className="border-b border-line p-5">
          <div className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">Room lifetime</div>
          {room.expiresAt && remaining !== null ? (
            <div className="flex items-start gap-3">
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                  remaining < 5 * 60_000
                    ? "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
                    : "bg-surface-2 text-muted"
                }`}
              >
                <Timer className="h-4 w-4" />
              </span>
              <div className="min-w-0 text-sm">
                <div className="font-semibold text-fg tabular-nums">Self-destructs in {formatRemaining(remaining)}</div>
                <div className="text-xs text-muted">
                  {LIFETIME_LABELS[room.lifetime]} room · ends at{" "}
                  {new Date(room.expiresAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}. Every
                  message and file is erased.
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-3 text-sm">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-muted">
                <InfinityIcon className="h-4 w-4" />
              </span>
              <div>
                <div className="font-semibold text-fg">No timer</div>
                <div className="text-xs text-muted">Lasts while people are in it: erased once everyone has left.</div>
              </div>
            </div>
          )}
        </section>

        {/* Host controls */}
        <section className="border-b border-line p-5">
          {isHost ? (
            <>
              <div className="mb-3 text-xs font-semibold tracking-wide text-muted uppercase">Host controls</div>
              <button
                role="switch"
                aria-checked={room.locked}
                onClick={onToggleLock}
                className="flex w-full items-center gap-3 rounded-xl border border-line p-3 text-left transition hover:bg-surface-2"
              >
                <span
                  className={`flex h-9 w-9 items-center justify-center rounded-lg ${
                    room.locked ? "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300" : "bg-surface-2 text-muted"
                  }`}
                >
                  {room.locked ? <Lock className="h-4 w-4" /> : <LockOpen className="h-4 w-4" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{room.locked ? "Room locked" : "Lock room"}</span>
                  <span className="block text-xs text-muted">
                    {room.locked ? "No one new can join" : "Stop new people from joining"}
                  </span>
                </span>
                <span
                  className={`relative h-6 w-11 shrink-0 rounded-full transition ${room.locked ? "bg-amber-500" : "bg-muted/40"}`}
                >
                  <span
                    className={`absolute top-0.5 h-5 w-5 rounded-full bg-surface shadow transition-all ${
                      room.locked ? "left-[22px]" : "left-0.5"
                    }`}
                  />
                </span>
              </button>
              {confirmDelete ? (
                <div className="mt-2 rounded-xl border border-rose-300 bg-rose-50 p-3 dark:border-rose-500/40 dark:bg-rose-500/10" role="alert">
                  <p className="text-sm font-semibold text-rose-700 dark:text-rose-300">Delete this room for everyone?</p>
                  <p className="mt-0.5 text-xs text-rose-700/80 dark:text-rose-300/80">
                    Every message, photo and file in it is erased, and the code stops working. This can&apos;t be undone.
                  </p>
                  <div className="mt-2.5 flex gap-2">
                    <button
                      onClick={() => {
                        setConfirmDelete(false);
                        onDeleteRoom();
                      }}
                      className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                    >
                      Delete room
                    </button>
                    <button onClick={() => setConfirmDelete(false)} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-muted hover:bg-surface-2">
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  onClick={() => setConfirmDelete(true)}
                  className="mt-2 flex w-full items-center gap-3 rounded-xl border border-line p-3 text-left text-rose-600 transition hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/10"
                >
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-rose-500/10">
                    <Trash2 className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">Delete room</span>
                    <span className="block text-xs text-muted">Erase it for everyone</span>
                  </span>
                </button>
              )}
            </>
          ) : (
            <div className="flex items-center gap-2 text-sm text-muted">
              {room.locked ? (
                <>
                  <Lock className="h-4 w-4 text-amber-600" /> The host has locked this room.
                </>
              ) : (
                <>
                  <LockOpen className="h-4 w-4 text-muted" /> Open: anyone with the code can join.
                </>
              )}
            </div>
          )}
        </section>

        {/* Participants */}
        <section className="p-5">
          <div className="mb-3 flex items-baseline justify-between">
            <span className="text-xs font-semibold tracking-wide text-muted uppercase">
              Participants · {room.participants.length}
            </span>
            <span className="text-xs text-muted">{onlineCount} online</span>
          </div>
          <ul className="space-y-1">
            {room.participants.map((p) => {
              const self = p.id === selfId;
              const host = p.id === room.hostId;
              const confirming = confirmKick === p.id;
              return (
                <li key={p.id} className="group flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-surface-2">
                  <Avatar emoji={p.emoji} color={p.color} online={p.online} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-medium text-fg">{p.name}</span>
                      {self && <span className="text-xs text-muted">(you)</span>}
                    </div>
                    <div className="flex items-center gap-1 text-xs text-muted">
                      {host && (
                        <span className="inline-flex items-center gap-0.5 font-medium text-amber-600">
                          <Crown className="h-3 w-3" /> Host
                        </span>
                      )}
                      {host && !p.online && <span>·</span>}
                      {!p.online && <span>offline</span>}
                    </div>
                  </div>
                  {isHost && !self && (
                    confirming ? (
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => {
                            onKick(p.id);
                            setConfirmKick(null);
                          }}
                          className="rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-700"
                        >
                          Remove
                        </button>
                        <button
                          onClick={() => setConfirmKick(null)}
                          className="rounded-lg p-1 text-muted hover:bg-surface-3 hover:text-fg"
                          aria-label="Cancel"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setConfirmKick(p.id)}
                        className="rounded-lg p-2 text-muted opacity-100 transition hover:bg-rose-50 dark:bg-rose-500/10 dark:text-rose-300 hover:text-rose-600 lg:opacity-0 lg:group-hover:opacity-100 lg:focus:opacity-100"
                        aria-label={`Remove ${p.name}`}
                        title={`Remove ${p.name}`}
                      >
                        <UserX className="h-4 w-4" />
                      </button>
                    )
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}
