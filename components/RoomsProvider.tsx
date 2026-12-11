"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { getSocket, request } from "@/lib/socket";
import { toProfile, type SavedProfile } from "@/lib/profile";
import { previewText } from "@/lib/messagePreview";
import {
  forgetRoom,
  patchRoom,
  readJoinedRooms,
  rememberRoom,
  sortRooms,
  updateJoinedRooms,
  useJoinedRooms,
  type GoneReason,
  type JoinedRoom,
} from "@/lib/joinedRooms";
import type { ChatMessage, ReceiptUpdate, RoomState, RoomSummary } from "@/lib/types";

type RoomsContext = {
  profile: SavedProfile;
  rooms: JoinedRoom[];
  activeCode: string | null;
  selfId: string;
  /** Switch the chat view to a room (the other rooms stay connected). */
  openRoom: (code: string) => void;
  /** Mobile: the room list is a drawer over the chat. */
  listOpen: boolean;
  setListOpen: (open: boolean) => void;
  /** The chat view reports a successful join (adds the room to the list). */
  roomJoined: (summary: RoomSummary) => void;
  /** The chat view left a room for good. */
  roomLeft: (code: string) => void;
  /** Our own sent message (the server doesn't echo it back to the sending connection). */
  messageSent: (code: string, m: ChatMessage) => void;
};

const Ctx = createContext<RoomsContext | null>(null);

export function useRooms() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useRooms must be used inside <RoomsProvider>");
  return ctx;
}

/** The one-line "last message" for the list, from a live message. */
function lastFrom(m: ChatMessage): RoomSummary["last"] {
  return {
    id: m.id,
    seq: m.seq,
    ts: m.ts,
    type: m.type,
    userId: m.type === "user" ? m.userId : null,
    name: m.type === "user" ? m.name : null,
    text: m.type === "user" ? (m.deleted ? "This message was deleted" : previewText(m)) : m.text,
    deleted: m.type === "user" && m.deleted,
  };
}

const withSummary = (r: JoinedRoom, fn: (s: RoomSummary) => RoomSummary): JoinedRoom => (r.summary ? { ...r, summary: fn(r.summary) } : r);

/**
 * Keeps this browser's chat list live across every joined room: one connection is a member of all of
 * them at once, so new messages, unread counts and room closures arrive even for rooms not on screen.
 */
export default function RoomsProvider({
  profile,
  selfId,
  activeCode,
  children,
}: {
  profile: SavedProfile;
  selfId: string;
  activeCode: string | null;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const joined = useJoinedRooms();
  const rooms = useMemo(() => sortRooms(joined), [joined]);
  const [listOpen, setListOpen] = useState(false);
  const activeRef = useRef(activeCode);
  const profileRef = useRef(profile);
  useEffect(() => {
    activeRef.current = activeCode;
    profileRef.current = profile;
  });

  // Opening a room clears its badge.
  useEffect(() => {
    if (activeCode) patchRoom(activeCode, (r) => withSummary(r, (s) => (s.unread ? { ...s, unread: 0 } : s)));
  }, [activeCode]);

  const markGone = useCallback((code: string, gone: GoneReason) => patchRoom(code, (r) => ({ ...r, gone })), []);

  useEffect(() => {
    const socket = getSocket();

    // On every (re)connect: rejoin every room in the list and refresh previews/unread counts.
    const sync = async () => {
      const codes = readJoinedRooms()
        .filter((r) => !r.gone)
        .map((r) => r.code);
      if (!codes.length) return;
      try {
        const res = await request<{ rooms: RoomSummary[]; gone: { code: string; reason: GoneReason }[] }>("rooms:sync", {
          codes,
          profile: toProfile(profileRef.current),
        });
        if (!res.ok) return;
        const fresh = new Map(res.rooms.map((s) => [s.code, s]));
        const gone = new Map(res.gone.map((g) => [g.code, g.reason]));
        updateJoinedRooms((list) =>
          list
            .filter((r) => gone.get(r.code) !== "left") // left on another device: drop it here too
            .map((r) => {
              const s = fresh.get(r.code);
              if (s) return { ...r, gone: null, summary: r.code === activeRef.current ? { ...s, unread: 0 } : s };
              const reason = gone.get(r.code);
              return reason ? { ...r, gone: reason } : r;
            }),
        );
      } catch {
        // offline: keep the cached list
      }
    };

    const onMessage = (m: ChatMessage & { code?: string }) => {
      const code = m.code;
      if (!code) return;
      const fromOther = m.type === "user" && m.userId !== selfId;
      // Several tabs share this list: only a message newer than the stored last one counts, so
      // every tab can apply the same message and the badge still goes up once.
      patchRoom(code, (r) =>
        withSummary(r, (s) => {
          if (s.last && m.seq <= s.last.seq) return s;
          const unread = fromOther && code !== activeRef.current ? s.unread + 1 : code === activeRef.current ? 0 : s.unread;
          return { ...s, last: lastFrom(m), lastActivity: m.ts, unread };
        }),
      );
      // Rooms in the background still confirm delivery (the open room's chat view handles its own receipts).
      if (fromOther && code !== activeRef.current) getSocket().emit("receipt", { code, delivered: m.seq });
    };

    const onUpdated = (m: ChatMessage & { code?: string }) => {
      if (!m.code) return;
      patchRoom(m.code, (r) => withSummary(r, (s) => (s.last?.id === m.id ? { ...s, last: lastFrom(m) } : s)));
    };

    // Read in another tab or on another device: clear the badge here too.
    const onReceipt = (u: ReceiptUpdate) => {
      if (!u.code || u.userId !== selfId) return;
      patchRoom(u.code, (r) => withSummary(r, (s) => (s.unread && s.last && u.lastSeen >= s.last.seq ? { ...s, unread: 0 } : s)));
    };

    const onState = (state: RoomState) => {
      patchRoom(state.code, (r) =>
        withSummary(r, (s) => ({
          ...s,
          hostId: state.hostId,
          locked: state.locked,
          members: state.participants.length,
          online: state.participants.filter((p) => p.online).length,
        })),
      );
    };

    const onExpired = ({ code }: { code: string }) => markGone(code, "expired");
    const onDeleted = ({ code }: { code: string }) => markGone(code, "deleted");
    const onKicked = ({ code }: { code: string }) => markGone(code, "kicked");
    const onLeft = ({ code }: { code: string }) => forgetRoom(code);

    socket.on("connect", sync);
    socket.on("message:new", onMessage);
    socket.on("message:updated", onUpdated);
    socket.on("receipt:update", onReceipt);
    socket.on("room:state", onState);
    socket.on("room:expired", onExpired);
    socket.on("room:deleted", onDeleted);
    socket.on("room:kicked", onKicked);
    socket.on("room:left", onLeft);
    if (socket.connected) sync();
    return () => {
      socket.off("connect", sync);
      socket.off("message:new", onMessage);
      socket.off("message:updated", onUpdated);
      socket.off("receipt:update", onReceipt);
      socket.off("room:state", onState);
      socket.off("room:expired", onExpired);
      socket.off("room:deleted", onDeleted);
      socket.off("room:kicked", onKicked);
      socket.off("room:left", onLeft);
    };
  }, [selfId, markGone]);

  // Total unread in the tab title, like WhatsApp Web.
  const totalUnread = rooms.reduce((n, r) => n + (r.gone || r.code === activeCode ? 0 : (r.summary?.unread ?? 0)), 0);
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\) /, "");
    document.title = totalUnread ? `(${totalUnread}) ${base}` : base;
  }, [totalUnread]);

  // Stable callbacks: the chat view keys effects on them (a new identity would make it join again).
  const openRoom = useCallback(
    (code: string) => {
      setListOpen(false);
      if (code !== activeRef.current) router.push(`/room/${code}`);
    },
    [router],
  );
  const roomJoined = useCallback(
    (summary: RoomSummary) => rememberRoom(summary.code, summary.code === activeRef.current ? { ...summary, unread: 0 } : summary),
    [],
  );
  const roomLeft = useCallback((code: string) => forgetRoom(code), []);
  const messageSent = useCallback(
    (code: string, m: ChatMessage) =>
      patchRoom(code, (r) => withSummary(r, (s) => (s.last && m.seq <= s.last.seq ? s : { ...s, last: lastFrom(m), lastActivity: m.ts }))),
    [],
  );

  const value = useMemo<RoomsContext>(
    () => ({ profile, rooms, activeCode, selfId, openRoom, listOpen, setListOpen, roomJoined, roomLeft, messageSent }),
    [profile, rooms, activeCode, selfId, openRoom, listOpen, roomJoined, roomLeft, messageSent],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
