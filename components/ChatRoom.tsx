"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Ban, Bomb, Crown, Loader2, Lock, LogOut, MessagesSquare, Timer, Trash2, UserX, Users, WifiOff } from "lucide-react";
import AttachmentPreview from "./AttachmentPreview";
import MediaViewer from "./MediaViewer";
import CameraModal from "./CameraModal";
import StickerMaker from "./StickerMaker";
import { ContactModal, EventModal, PollModal, type EventDraft, type PollDraft } from "./StructuredModals";
import type { AttachOption } from "./AttachMenu";
import Avatar from "./Avatar";
import Composer, { type ComposerHandle } from "./Composer";
import MessageList, { type MessageHandlers } from "./MessageList";
import { EDIT_WINDOW_MS } from "./MessageBubble";
import Sidebar from "./Sidebar";
import ThemeToggle from "./ThemeToggle";
import { useRooms } from "./RoomsProvider";
import { forgetRoom } from "@/lib/joinedRooms";
import { getSocket, request } from "@/lib/socket";
import { getUserId, randomId, toProfile, type SavedProfile } from "@/lib/profile";
import { copyText } from "@/lib/clipboard";
import {
  ATTACH_ACCEPT,
  AUDIO_ACCEPT,
  DOCUMENT_ACCEPT,
  checkAttachment,
  checkAudioFile,
  checkDocument,
  mediaUrl,
  probeMedia,
  uploadMedia,
  type MediaMeta,
} from "@/lib/media";
import { addSticker, getSticker } from "@/lib/stickers";
import { addFavorite, favoriteForSource, getFavorite, removeFavorite } from "@/lib/favoriteStickers";
import { previewText } from "@/lib/messagePreview";
import { formatRemaining, useCountdown } from "@/lib/useCountdown";
import type { VoiceResult } from "@/lib/useVoiceRecorder";
import type {
  ChatEvent,
  ChatMessage,
  ContactCard,
  MediaKind,
  Poll,
  ReceiptUpdate,
  RoomState,
  RoomSummary,
  Rsvp,
  TypingEvent,
  UserMessage,
} from "@/lib/types";

type Attachment = {
  blob: Blob;
  mime: string;
  kind: MediaKind;
  viewOnce: boolean;
  meta: MediaMeta;
  /** Documents and audio files keep their name. */
  name?: string;
  /** Tells the server how to treat the upload ("file" = document). */
  uploadKind?: "file" | "sticker";
};
/** What the client sends for structured messages (the server fills in ids, votes, RSVPs). */
type Structured = { contact: ContactCard } | { poll: PollDraft } | { event: EventDraft };
type SendOptions = { reuse?: UserMessage; attachment?: Attachment; structured?: Structured };
type ModalKind = "camera" | "contact" | "poll" | "event" | "sticker";

const isHttpLink = (s: string) => /^https?:\/\/\S+$/i.test(s);

type Status = "joining" | "joined" | "error" | "kicked" | "expired" | "deleted" | "left";

// Typing: re-announce every few seconds while typing; stop after a pause. Receivers expire stale entries.
const TYPING_REFRESH_MS = 2500;
const TYPING_IDLE_MS = 3000;
const TYPING_EXPIRE_MS = 6000;

/** "Delete for me" is per person and per room, kept in this browser. */
function hiddenKey(code: string, selfId: string) {
  return `roomchat:hidden:${code}:${selfId}`;
}

export default function ChatRoom({ code, profile }: { code: string; profile: SavedProfile }) {
  const router = useRouter();
  const selfId = useMemo(() => getUserId(), []);
  const roomsCtx = useRooms();
  const { roomJoined, messageSent } = roomsCtx;
  const [confirmLeave, setConfirmLeave] = useState(false);

  /** Every room event names its room: this connection is in all of the person's rooms at once. */
  const roomRequest = useCallback(
    <T = object,>(event: string, payload: object = {}, timeoutMs?: number) => request<T>(event, { ...payload, code }, timeoutMs),
    [code],
  );
  const [status, setStatus] = useState<Status>("joining");
  const [errorText, setErrorText] = useState("");
  const [room, setRoom] = useState<RoomState | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [connected, setConnected] = useState(true);
  const [visible, setVisible] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<UserMessage | null>(null);
  const [editing, setEditing] = useState<UserMessage | null>(null);
  const [deleting, setDeleting] = useState<UserMessage | null>(null);
  const [typingIds, setTypingIds] = useState<string[]>([]);
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());

  const statusRef = useRef<Status>("joining");
  const composer = useRef<ComposerHandle>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const myTyping = useRef<{ active: boolean; lastSent: number; idle: ReturnType<typeof setTimeout> | null }>({
    active: false,
    lastSent: 0,
    idle: null,
  });
  const receiptSent = useRef({ delivered: 0, seen: 0 });
  const [picked, setPicked] = useState<{ file: File; kind: MediaKind } | null>(null);
  const [modal, setModal] = useState<ModalKind | null>(null);
  const docInput = useRef<HTMLInputElement>(null);
  const mediaInput = useRef<HTMLInputElement>(null);
  const audioInput = useRef<HTMLInputElement>(null);
  // Structured payloads kept for retrying failed sends.
  const structuredDrafts = useRef(new Map<string, Structured>());
  const [viewer, setViewer] = useState<{ url: string; viewOnce: boolean; filename?: string } | null>(null);
  // Files kept for retrying failed uploads, and object URLs to release on unmount.
  const attachments = useRef(new Map<string, Attachment>());
  const objectUrls = useRef<string[]>([]);
  const remaining = useCountdown(room?.expiresAt ?? null);

  useEffect(() => {
    const urls = objectUrls.current;
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  const updateStatus = useCallback((s: Status) => {
    statusRef.current = s;
    setStatus(s);
  }, []);

  const showToast = useCallback((text: string) => {
    setToast(text);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3000);
  }, []);

  // ---------- "Delete for me" persistence ----------
  useEffect(() => {
    try {
      const raw = localStorage.getItem(hiddenKey(code, selfId));
      if (raw) setHidden(new Set(JSON.parse(raw)));
    } catch {
      // ignore corrupt storage
    }
  }, [code, selfId]);

  const hideForMe = useCallback(
    (id: string) => {
      setHidden((prev) => {
        const next = new Set(prev);
        next.add(id);
        localStorage.setItem(hiddenKey(code, selfId), JSON.stringify([...next].slice(-500)));
        return next;
      });
    },
    [code, selfId],
  );

  // ---------- Typing (incoming) ----------
  const removeTyping = useCallback((userId: string) => {
    clearTimeout(typingTimers.current[userId]);
    delete typingTimers.current[userId];
    setTypingIds((prev) => (prev.includes(userId) ? prev.filter((id) => id !== userId) : prev));
  }, []);

  // ---------- Joining & socket events ----------
  const join = useCallback(async () => {
    try {
      const res = await request<{ room: RoomState; messages: ChatMessage[]; summary: RoomSummary }>("room:join", {
        code,
        profile: toProfile(profile),
      });
      if (!res.ok) {
        setErrorText(res.error);
        updateStatus("error");
        return;
      }
      setRoom(res.room);
      roomJoined(res.summary); // into the chat list (or refreshed there)
      // Keep local unsent messages that the server never saw.
      setMessages((prev) => {
        const known = new Set(res.messages.map((m) => (m.type === "user" ? m.clientId : null)));
        const local = prev.filter((m) => m.type === "user" && m.status && !known.has(m.clientId));
        return [...res.messages, ...local];
      });
      updateStatus("joined");
    } catch (e) {
      setErrorText((e as Error).message);
      updateStatus("error");
    }
  }, [code, profile, updateStatus, roomJoined]);

  useEffect(() => {
    const socket = getSocket();
    // Events for the person's other rooms arrive on the same connection: only take this room's.
    const mine = (p: { code?: string }) => !p.code || p.code === code;

    const onConnect = () => {
      setConnected(true);
      // Rejoin after reconnects (refreshes history), unless the room is gone for us.
      if (statusRef.current === "joining" || statusRef.current === "joined") join();
    };
    const onDisconnect = () => {
      setConnected(false);
      myTyping.current.active = false;
    };
    const onMessage = (m: ChatMessage & { code?: string }) => {
      if (!mine(m)) return;
      if (m.type === "user") removeTyping(m.userId);
      setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
    };
    const onUpdated = (m: UserMessage & { code?: string }) => {
      if (!mine(m)) return;
      setMessages((prev) => prev.map((x) => (x.id === m.id ? m : x)));
      if (m.deleted) setReplyTo((r) => (r?.id === m.id ? null : r));
    };
    const onState = (r: RoomState) => {
      if (r.code !== code) return;
      setRoom(r);
      // Drop typing indicators for people who left.
      const ids = new Set(r.participants.map((p) => p.id));
      setTypingIds((prev) => (prev.every((id) => ids.has(id)) ? prev : prev.filter((id) => ids.has(id))));
    };
    const onReceipt = (u: ReceiptUpdate) =>
      mine(u) &&
      setRoom((r) =>
        r
          ? {
              ...r,
              participants: r.participants.map((p) =>
                p.id === u.userId ? { ...p, lastDelivered: u.lastDelivered, lastSeen: u.lastSeen } : p,
              ),
            }
          : r,
      );
    const onTyping = ({ userId, typing, code: c }: TypingEvent) => {
      if (userId === selfId || (c && c !== code)) return;
      if (!typing) return removeTyping(userId);
      clearTimeout(typingTimers.current[userId]);
      typingTimers.current[userId] = setTimeout(() => removeTyping(userId), TYPING_EXPIRE_MS);
      setTypingIds((prev) => (prev.includes(userId) ? prev : [...prev, userId]));
    };
    const onKicked = (p: { code?: string }) => mine(p) && updateStatus("kicked");
    const onExpired = (p: { code?: string }) => mine(p) && updateStatus("expired");
    const onDeleted = (p: { code?: string }) => mine(p) && updateStatus("deleted");
    const onLeft = (p: { code?: string }) => mine(p) && updateStatus("left"); // left from another tab

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("message:new", onMessage);
    socket.on("message:updated", onUpdated);
    socket.on("room:state", onState);
    socket.on("receipt:update", onReceipt);
    socket.on("typing", onTyping);
    socket.on("room:kicked", onKicked);
    socket.on("room:expired", onExpired);
    socket.on("room:deleted", onDeleted);
    socket.on("room:left", onLeft);
    if (socket.connected) onConnect();
    else setConnected(false);

    const timers = typingTimers.current;
    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("message:new", onMessage);
      socket.off("message:updated", onUpdated);
      socket.off("room:state", onState);
      socket.off("receipt:update", onReceipt);
      socket.off("typing", onTyping);
      socket.off("room:kicked", onKicked);
      socket.off("room:expired", onExpired);
      socket.off("room:deleted", onDeleted);
      socket.off("room:left", onLeft);
      Object.values(timers).forEach(clearTimeout);
      // Switching to another chat is not leaving: we stay a member and keep getting this room's
      // messages (as unread counts in the list). Only the Leave button ends membership.
      if (myTyping.current.active) socket.emit("typing", { code, typing: false });
      myTyping.current.active = false;
    };
  }, [join, updateStatus, removeTyping, selfId, code]);

  // ---------- Read receipts (outgoing) ----------
  useEffect(() => {
    const onVis = () => setVisible(document.visibilityState === "visible");
    onVis();
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  const maxSeq = useMemo(() => messages.reduce((max, m) => Math.max(max, m.seq || 0), 0), [messages]);

  useEffect(() => {
    if (status !== "joined" || !connected || !maxSeq) return;
    const sent = receiptSent.current;
    const payload: { delivered?: number; seen?: number } = {};
    if (maxSeq > sent.delivered) payload.delivered = maxSeq;
    // "Seen" only while this tab is actually on screen.
    if (visible && maxSeq > sent.seen) payload.seen = maxSeq;
    if (!payload.delivered && !payload.seen) return;
    getSocket().emit("receipt", { ...payload, code });
    sent.delivered = Math.max(sent.delivered, payload.delivered ?? 0, payload.seen ?? 0);
    if (payload.seen) sent.seen = payload.seen;
  }, [maxSeq, visible, status, connected, code]);

  // ---------- Typing (outgoing) ----------
  const stopTyping = useCallback(() => {
    const t = myTyping.current;
    if (t.idle) clearTimeout(t.idle);
    t.idle = null;
    if (t.active) {
      t.active = false;
      getSocket().emit("typing", { code, typing: false });
    }
  }, [code]);

  function onDraftChange(text: string) {
    setDraft(text);
    if (editing) return; // editing an old message isn't "typing"
    if (!text.trim()) return stopTyping();
    const t = myTyping.current;
    const now = Date.now();
    if (!t.active || now - t.lastSent > TYPING_REFRESH_MS) {
      getSocket().emit("typing", { code, typing: true });
      t.active = true;
      t.lastSent = now;
    }
    if (t.idle) clearTimeout(t.idle);
    t.idle = setTimeout(stopTyping, TYPING_IDLE_MS);
  }

  useEffect(() => stopTyping, [stopTyping]);

  // ---------- Sending, editing, deleting, reacting ----------
  /**
   * Sends text, an upload (photo/video/voice/audio file/document/sticker, with optional caption)
   * or a structured message (contact/poll/event). `reuse` retries a failed message.
   */
  async function sendMessage(text: string, reply: UserMessage | null, opts: SendOptions = {}) {
    const { reuse } = opts;
    const clientId = reuse?.clientId ?? randomId();
    const localId = `local-${clientId}`;
    const att = opts.attachment ?? (reuse?.clientId ? attachments.current.get(reuse.clientId) : undefined);
    if (att) attachments.current.set(clientId, att);
    const structured = opts.structured ?? (reuse?.clientId ? structuredDrafts.current.get(reuse.clientId) : undefined);
    if (structured) structuredDrafts.current.set(clientId, structured);

    let localUrl = reuse?.media?.localUrl;
    // The sender never gets to look at their own view-once photo again, so no local preview for it.
    if (att && !localUrl && !att.viewOnce) {
      localUrl = URL.createObjectURL(att.blob);
      objectUrls.current.push(localUrl);
    }

    // Local stand-ins for structured messages until the server's version arrives.
    const contact: ContactCard | null = structured && "contact" in structured ? structured.contact : null;
    const poll: Poll | null =
      structured && "poll" in structured
        ? {
            question: structured.poll.question,
            multiple: structured.poll.multiple,
            options: structured.poll.options.map((t, i) => ({ id: `o${i}`, text: t, votes: [] })),
          }
        : null;
    const event: ChatEvent | null =
      structured && "event" in structured
        ? { ...structured.event, link: isHttpLink(structured.event.location) ? structured.event.location : null, rsvps: {} }
        : null;

    const pending: UserMessage = {
      id: localId,
      seq: 0,
      clientId,
      type: "user",
      userId: selfId,
      name: profile.name,
      emoji: profile.emoji,
      color: profile.color,
      text,
      ts: Date.now(),
      replyTo:
        reuse?.replyTo ??
        (reply ? { id: reply.id, userId: reply.userId, name: reply.name, color: reply.color, text: previewText(reply) } : null),
      reactions: {},
      editedAt: null,
      deleted: false,
      media: att
        ? {
            id: "",
            kind: att.kind,
            mime: att.mime,
            size: att.blob.size,
            width: att.meta.width ?? null,
            height: att.meta.height ?? null,
            duration: att.meta.duration ?? null,
            waveform: att.meta.waveform ?? null,
            viewOnce: att.viewOnce,
            openedBy: [],
            expired: false,
            name: att.name ?? null,
            voice: att.kind === "audio" && !att.name,
            localUrl,
            progress: 0,
          }
        : null,
      contact,
      poll,
      event,
      status: "pending",
    };
    setMessages((prev) => [...prev.filter((m) => m.id !== localId), pending]);
    try {
      let mediaPayload: (MediaMeta & { id: string }) | null = null;
      if (att) {
        const id = await uploadMedia(
          att.blob,
          att.mime,
          { viewOnce: att.viewOnce, kind: att.uploadKind, name: att.name, code },
          (progress) =>
            setMessages((prev) =>
              prev.map((m) => (m.id === localId && m.type === "user" && m.media ? { ...m, media: { ...m.media, progress } } : m)),
            ),
        );
        mediaPayload = { id, ...att.meta };
      }
      const res = await roomRequest<{ message: UserMessage }>("message:send", {
        text,
        clientId,
        replyToId: pending.replyTo?.id ?? null,
        media: mediaPayload,
        ...(structured ?? {}),
      });
      if (!res.ok) throw new Error(res.error);
      attachments.current.delete(clientId);
      structuredDrafts.current.delete(clientId);
      // Keep showing the local copy so the picture doesn't flicker while the server copy loads.
      messageSent(code, res.message);
      const sent = res.message.media && localUrl ? { ...res.message, media: { ...res.message.media, localUrl } } : res.message;
      setMessages((prev) => prev.map((m) => (m.id === localId ? sent : m)));
    } catch (e) {
      setMessages((prev) => prev.map((m) => (m.id === localId ? { ...pending, status: "failed" } : m)));
      showToast((e as Error).message);
    }
  }

  /** Uses (and clears) the reply target, for one-shot sends from menus and dialogs. */
  function takeReply() {
    const reply = replyTo;
    setReplyTo(null);
    return reply;
  }

  function onAttachOption(option: AttachOption) {
    if (option === "document") docInput.current?.click();
    else if (option === "media") mediaInput.current?.click();
    else if (option === "audio") audioInput.current?.click();
    else setModal(option);
  }

  function sendDocuments(files: File[]) {
    let reply = takeReply();
    for (const file of files) {
      const error = checkDocument(file);
      if (error) {
        showToast(error);
        continue;
      }
      sendMessage("", reply, {
        attachment: { blob: file, mime: file.type, kind: "file", uploadKind: "file", name: file.name, viewOnce: false, meta: {} },
      });
      reply = null; // only the first file carries the reply
    }
  }

  async function sendAudioFile(file: File) {
    const check = checkAudioFile(file);
    if ("error" in check) return showToast(check.error);
    const url = URL.createObjectURL(file);
    const meta = await probeMedia(url, "audio");
    URL.revokeObjectURL(url);
    sendMessage("", takeReply(), {
      attachment: { blob: file, mime: check.mime, kind: "audio", name: file.name, viewOnce: false, meta },
    });
  }

  async function sendSticker(blob: Blob, save: boolean) {
    setModal(null);
    if (save) {
      try {
        await addSticker(blob);
      } catch {
        showToast("Couldn't save to My Stickers (storage unavailable), but it was still sent.");
      }
    }
    sendMessage("", takeReply(), {
      attachment: {
        blob,
        mime: blob.type || "image/png",
        kind: "sticker",
        uploadKind: "sticker",
        viewOnce: false,
        meta: { width: 512, height: 512 },
      },
    });
  }

  /** A sticker from "My Stickers" or Favorites, sent as a fresh upload (works in any room). */
  async function sendStoredSticker(load: Promise<Blob | null>) {
    setModal(null);
    const blob = await load.catch(() => null);
    if (!blob) return showToast("That sticker is no longer saved.");
    sendMessage("", takeReply(), {
      attachment: { blob, mime: blob.type || "image/png", kind: "sticker", uploadKind: "sticker", viewOnce: false, meta: { width: 512, height: 512 } },
    });
  }

  const sendSavedSticker = (id: string) => sendStoredSticker(getSticker(id));
  const sendFavoriteSticker = (id: string) => sendStoredSticker(getFavorite(id));

  /** Star on any sticker in the chat: save its image to this browser's Favorites (or take it out again). */
  async function toggleFavorite(m: UserMessage) {
    const media = m.media;
    if (!media || media.kind !== "sticker") return;
    const existing = favoriteForSource(media.id);
    if (existing) {
      await removeFavorite(existing.id);
      return showToast("Removed from Favorites");
    }
    const src = media.localUrl ?? mediaUrl(media.id);
    const blob = await fetch(src)
      .then((r) => (r.ok ? r.blob() : null))
      .catch(() => null);
    if (!blob || !blob.type.startsWith("image/")) return showToast("This sticker is no longer available.");
    try {
      const result = await addFavorite(blob, media.id);
      showToast(result === "added" ? "Added to Favorites" : "Already in Favorites");
    } catch (e) {
      showToast((e as Error).message);
    }
  }

  function sendStructured(structured: Structured) {
    setModal(null);
    sendMessage("", takeReply(), { structured });
  }

  /** Optimistic update for a server-synced card, reverted if the server refuses. */
  async function optimistic(m: UserMessage, change: (m: UserMessage) => UserMessage, event: string, payload: object) {
    const before = messages.find((x) => x.id === m.id);
    setMessages((prev) => prev.map((x) => (x.id === m.id && x.type === "user" ? change(x) : x)));
    try {
      const res = await roomRequest(event, payload);
      if (!res.ok) throw new Error(res.error);
    } catch (e) {
      if (before) setMessages((prev) => prev.map((x) => (x.id === m.id ? before : x)));
      showToast((e as Error).message);
    }
  }

  function vote(m: UserMessage, optionIds: string[]) {
    optimistic(
      m,
      (x) =>
        x.poll
          ? {
              ...x,
              poll: {
                ...x.poll,
                options: x.poll.options.map((o) => ({
                  ...o,
                  votes: [...o.votes.filter((v) => v !== selfId), ...(optionIds.includes(o.id) ? [selfId] : [])],
                })),
              },
            }
          : x,
      "poll:vote",
      { messageId: m.id, optionIds },
    );
  }

  function rsvp(m: UserMessage, status: Rsvp | null) {
    optimistic(
      m,
      (x) => {
        if (!x.event) return x;
        const rsvps = { ...x.event.rsvps };
        if (status) rsvps[selfId] = status;
        else delete rsvps[selfId];
        return { ...x, event: { ...x.event, rsvps } };
      },
      "event:rsvp",
      { messageId: m.id, status },
    );
  }

  const sendText = (text: string, reply: UserMessage | null) => sendMessage(text, reply);


  function handleAttach(file: File) {
    const check = checkAttachment(file);
    if ("error" in check) return showToast(check.error);
    setPicked({ file, kind: check.kind });
  }

  async function sendPicked({ caption, viewOnce }: { caption: string; viewOnce: boolean }) {
    if (!picked) return;
    const { file, kind } = picked;
    setPicked(null);
    const probeUrl = URL.createObjectURL(file);
    const meta = await probeMedia(probeUrl, kind);
    URL.revokeObjectURL(probeUrl);
    const reply = replyTo;
    setReplyTo(null);
    sendMessage(caption, reply, { attachment: { blob: file, mime: file.type, kind, viewOnce: viewOnce && kind === "image", meta } });
  }

  function handleVoice(r: VoiceResult) {
    const reply = replyTo;
    setReplyTo(null);
    sendMessage("", reply, {
      attachment: { blob: r.blob, mime: r.mime, kind: "audio", viewOnce: false, meta: { duration: r.duration, waveform: r.waveform } },
    });
  }

  async function openViewOnce(m: UserMessage) {
    try {
      const res = await roomRequest<{ mime: string; data: ArrayBuffer }>("media:open", { messageId: m.id }, 30_000);
      if (!res.ok) throw new Error(res.error);
      const url = URL.createObjectURL(new Blob([res.data], { type: res.mime }));
      setViewer({ url, viewOnce: true });
    } catch (e) {
      showToast((e as Error).message);
    }
  }

  function closeViewer() {
    // View-once photos are dropped from memory the moment the viewer closes.
    if (viewer?.viewOnce) URL.revokeObjectURL(viewer.url);
    setViewer(null);
  }

  async function saveEdit(target: UserMessage, text: string) {
    if (text === target.text) return;
    const before = messages.find((m) => m.id === target.id);
    setMessages((prev) =>
      prev.map((m) => (m.id === target.id && m.type === "user" ? { ...m, text, editedAt: Date.now() } : m)),
    );
    try {
      const res = await roomRequest("message:edit", { messageId: target.id, text });
      if (!res.ok) throw new Error(res.error);
    } catch (e) {
      if (before) setMessages((prev) => prev.map((m) => (m.id === target.id ? before : m)));
      showToast((e as Error).message);
    }
  }

  function submit() {
    const text = draft.trim();
    if (!text || !connected) return;
    setDraft("");
    composer.current?.resetHeight();
    if (editing) {
      const target = editing;
      setEditing(null);
      saveEdit(target, text);
      return;
    }
    stopTyping();
    const reply = replyTo;
    setReplyTo(null);
    sendText(text, reply);
  }

  function startEdit(m: UserMessage) {
    stopTyping();
    setReplyTo(null);
    setEditing(m);
    setDraft(m.text);
    composer.current?.focus();
  }

  function cancelEdit() {
    setEditing(null);
    setDraft("");
    composer.current?.resetHeight();
  }

  // If the message being edited is deleted (e.g. by the host), drop out of edit mode.
  useEffect(() => {
    if (!editing) return;
    const current = messages.find((m) => m.id === editing.id);
    if (!current || (current.type === "user" && current.deleted)) {
      setEditing(null);
      setDraft("");
      showToast("That message was deleted");
    }
  }, [messages, editing, showToast]);

  async function react(m: UserMessage, emoji: string) {
    const before = m.reactions;
    const next = { ...before };
    if (next[selfId] === emoji) delete next[selfId];
    else next[selfId] = emoji;
    setMessages((prev) => prev.map((x) => (x.id === m.id && x.type === "user" ? { ...x, reactions: next } : x)));
    try {
      const res = await roomRequest("message:react", { messageId: m.id, emoji });
      if (!res.ok) throw new Error(res.error);
    } catch (e) {
      setMessages((prev) => prev.map((x) => (x.id === m.id && x.type === "user" ? { ...x, reactions: before } : x)));
      showToast((e as Error).message);
    }
  }

  async function deleteForEveryone(m: UserMessage) {
    setDeleting(null);
    try {
      const res = await roomRequest("message:delete", { messageId: m.id });
      if (!res.ok) throw new Error(res.error);
    } catch (e) {
      showToast((e as Error).message);
    }
  }

  function deleteForMe(m: UserMessage) {
    setDeleting(null);
    hideForMe(m.id);
    if (replyTo?.id === m.id) setReplyTo(null);
    if (editing?.id === m.id) cancelEdit();
  }

  const handlers: MessageHandlers = {
    onReact: react,
    onReply: (m) => {
      if (editing) cancelEdit();
      setReplyTo(m);
      composer.current?.focus();
    },
    onEdit: startEdit,
    onDelete: (m) => setDeleting(m),
    onCopy: async (m) => showToast((await copyText(m.text)) ? "Message copied" : "Couldn't copy"),
    onRetry: (m) => sendMessage(m.text, null, { reuse: m }),
    onVote: vote,
    onRsvp: rsvp,
    onCopyText: async (text) => showToast((await copyText(text)) ? "Copied" : "Couldn't copy"),
    onToggleFavorite: toggleFavorite,
    onMention: (m, text) => {
      if (editing) cancelEdit();
      setReplyTo(m);
      setDraft(`${text} `);
      composer.current?.focus();
    },
    onOpenImage: (url, filename) => setViewer({ url, viewOnce: false, filename }),
    onOpenViewOnce: openViewOnce,
  };

  function editLast() {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.type === "user" && m.userId === selfId && !m.status && !m.deleted && !m.media && !m.contact && !m.poll && !m.event && !hidden.has(m.id)) {
        if (Date.now() - m.ts < EDIT_WINDOW_MS) startEdit(m);
        return;
      }
    }
  }

  async function hostAction(event: string, payload: object) {
    try {
      const res = await roomRequest(event, payload);
      if (!res.ok) showToast(res.error);
    } catch (e) {
      showToast((e as Error).message);
    }
  }

  /** Where to go when this room is no longer open: the most recent other chat, or home. */
  function goElsewhere() {
    const next = roomsCtx.rooms.find((r) => r.code !== code && !r.gone);
    router.push(next ? `/room/${next.code}` : "/");
  }

  /** Leave for good: membership ends (on every device) and the room leaves the chat list. */
  async function leave() {
    setConfirmLeave(false);
    stopTyping();
    try {
      await roomRequest("room:leave");
    } catch {
      // offline: the server drops us on its own terms; the list entry still goes
    }
    roomsCtx.roomLeft(code);
    goElsewhere();
  }

  const visibleMessages = useMemo(() => messages.filter((m) => !hidden.has(m.id)), [messages, hidden]);
  const typingPeople = useMemo(
    () => (room ? typingIds.map((id) => room.participants.find((p) => p.id === id)).filter((p) => !!p) : []),
    [typingIds, room],
  );

  // ---------- Non-chat screens (shown in the chat pane; the chat list stays usable) ----------
  if (status !== "joined" || !room) {
    const screens: Record<Exclude<Status, "joined">, { icon: React.ReactNode; title: string; body: string }> = {
      joining: { icon: <Loader2 className="h-7 w-7 animate-spin" />, title: `Opening ${code}…`, body: "Loading the conversation." },
      error: { icon: <Lock className="h-7 w-7" />, title: "Can't open this room", body: errorText },
      kicked: { icon: <UserX className="h-7 w-7" />, title: "You were removed", body: "The host removed you from this room." },
      expired: {
        icon: <Bomb className="h-7 w-7" />,
        title: "This room self-destructed",
        body: "Its timer ran out, so every message, photo and voice note in it has been erased.",
      },
      deleted: { icon: <Trash2 className="h-7 w-7" />, title: "This room was deleted", body: "The host deleted it, along with all of its messages and files." },
      left: { icon: <Ban className="h-7 w-7" />, title: "You left this room", body: "You left it in another tab or on another device." },
    };
    const sc = screens[status === "joined" ? "joining" : status];
    const ended = status === "kicked" || status === "expired" || status === "deleted" || status === "left";
    return (
      <main className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-16 shrink-0 items-center bg-header px-2 text-white md:hidden">
          <button onClick={() => roomsCtx.setListOpen(true)} className="rounded-full p-2 hover:bg-white/10" aria-label="Open chat list">
            <ArrowLeft className="h-5 w-5" />
          </button>
          <span className="ml-1 font-mono font-semibold tracking-wider">{code}</span>
        </div>
        <div className="flex flex-1 items-center justify-center p-5">
          <div className="w-full max-w-sm rounded-3xl bg-surface p-8 text-center shadow-xl animate-pop-in">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-pine/10 text-pine dark:bg-mint/10 dark:text-mint">
              {sc.icon}
            </div>
            <h1 className="text-xl font-bold text-fg">{sc.title}</h1>
            <p className="mt-2 text-sm text-muted">{sc.body}</p>
            {status !== "joining" && (
              <div className="mt-6 space-y-2">
                {status === "error" && (
                  <button
                    onClick={() => {
                      updateStatus("joining");
                      join();
                    }}
                    className="w-full rounded-xl bg-pine px-4 py-2.5 font-semibold text-white hover:bg-pine-light"
                  >
                    Try again
                  </button>
                )}
                {ended && (
                  <button
                    onClick={() => {
                      forgetRoom(code);
                      goElsewhere();
                    }}
                    className="w-full rounded-xl bg-pine px-4 py-2.5 font-semibold text-white hover:bg-pine-light"
                  >
                    Remove from chat list
                  </button>
                )}
                <button
                  onClick={() => roomsCtx.setListOpen(true)}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-line px-4 py-2.5 font-semibold text-fg hover:bg-surface-2 md:hidden"
                >
                  <MessagesSquare className="h-4 w-4" /> Your chats
                </button>
                <button
                  onClick={() => router.push("/")}
                  className="w-full rounded-xl border border-line px-4 py-2.5 font-semibold text-fg hover:bg-surface-2"
                >
                  Back to home
                </button>
              </div>
            )}
          </div>
        </div>
      </main>
    );
  }

  // ---------- Chat ----------
  const isHost = room.hostId === selfId;
  const online = room.participants.filter((p) => p.online);
  const typingText =
    typingPeople.length === 0
      ? null
      : typingPeople.length === 1
        ? `${typingPeople[0].name} is typing…`
        : typingPeople.length === 2
          ? `${typingPeople[0].name} and ${typingPeople[1].name} are typing…`
          : `${typingPeople.length} people are typing…`;
  const canDeleteForEveryone = deleting && !deleting.deleted && (deleting.userId === selfId || isHost);
  // Unread in the other chats, on the phone's back arrow (the list is hidden there).
  const otherUnread = roomsCtx.rooms.reduce((n, r) => n + (r.code === code || r.gone ? 0 : (r.summary?.unread ?? 0)), 0);
  const deleteRoom = () => hostAction("host:delete", {});

  return (
    <div className="flex min-w-0 flex-1 overflow-hidden">
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Header */}
        <header className="flex h-16 shrink-0 items-center gap-1 bg-header px-2 text-white shadow-sm sm:gap-2 sm:px-4">
          <button
            onClick={() => roomsCtx.setListOpen(true)}
            className="relative rounded-full p-2 hover:bg-white/10 md:hidden"
            aria-label="Open chat list"
          >
            <ArrowLeft className="h-5 w-5" />
            {otherUnread > 0 && (
              <span className="absolute top-0.5 right-0 min-w-4 rounded-full bg-mint px-1 text-[10px] leading-4 font-bold text-ink">
                {otherUnread > 99 ? "99+" : otherUnread}
              </span>
            )}
          </button>
          <button
            onClick={() => setSidebarOpen(true)}
            className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-1 py-1 text-left lg:pointer-events-none"
          >
            <div className="flex -space-x-2">
              {room.participants.slice(0, 3).map((p) => (
                <Avatar key={p.id} emoji={p.emoji} color={p.color} size="sm" />
              ))}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-semibold">
                <span className="font-mono tracking-wider">{room.code}</span>
                {room.locked && <Lock className="h-3.5 w-3.5 text-amber-300" aria-label="Locked" />}
                {isHost && <Crown className="h-3.5 w-3.5 text-amber-300" aria-label="You are the host" />}
                {remaining !== null && (
                  <span
                    className={`ml-1 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] font-medium tabular-nums ${
                      remaining < 5 * 60_000 ? "bg-rose-500/90 text-white" : "bg-white/15 text-white/90"
                    }`}
                    title="This room self-destructs when the timer runs out"
                  >
                    <Timer className="h-3 w-3" /> {formatRemaining(remaining)}
                  </span>
                )}
              </div>
              <div className={`truncate text-xs ${typingText ? "font-medium text-mint" : "text-white/70"}`} aria-live="polite">
                {typingText ?? online.map((p) => (p.id === selfId ? "You" : p.name)).join(", ")}
              </div>
            </div>
          </button>
          <ThemeToggle className="text-white hover:bg-white/10" />
          {isHost && (
            <button
              onClick={() => hostAction("host:lock", { locked: !room.locked })}
              className={`rounded-full p-2 transition hover:bg-white/10 ${room.locked ? "text-amber-300" : ""}`}
              aria-label={room.locked ? "Unlock room" : "Lock room"}
              title={room.locked ? "Unlock room" : "Lock room"}
            >
              <Lock className="h-5 w-5" />
            </button>
          )}
          <button
            onClick={() => setSidebarOpen(true)}
            className="relative rounded-full p-2 hover:bg-white/10 lg:hidden"
            aria-label="Participants"
          >
            <Users className="h-5 w-5" />
            <span className="absolute top-0.5 right-0.5 min-w-4 rounded-full bg-mint px-1 text-[10px] leading-4 font-bold text-ink">
              {room.participants.length}
            </span>
          </button>
          <button
            onClick={() => setConfirmLeave(true)}
            className="inline-flex items-center gap-1.5 rounded-lg p-2 text-sm font-medium hover:bg-white/10 lg:px-3"
            aria-label="Leave room"
            title="Leave room"
          >
            <LogOut className="h-4 w-4" /> <span className="hidden lg:inline">Leave</span>
          </button>
        </header>

        {!connected && (
          <div className="flex items-center justify-center gap-2 bg-amber-100 px-3 py-1.5 text-sm text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">
            <WifiOff className="h-4 w-4" /> Connection lost. Reconnecting…
          </div>
        )}

        <MessageList
          messages={visibleMessages}
          participants={room.participants}
          selfId={selfId}
          typing={typingPeople}
          handlers={handlers}
        />

        <Composer
          ref={composer}
          value={draft}
          onChange={onDraftChange}
          onSubmit={submit}
          connected={connected}
          selfId={selfId}
          replyTo={replyTo}
          onCancelReply={() => setReplyTo(null)}
          editing={editing}
          onCancelEdit={cancelEdit}
          onEditLast={editLast}
          onAttach={handleAttach}
          onAttachOption={onAttachOption}
          onSticker={sendSavedSticker}
          onFavoriteSticker={sendFavoriteSticker}
          onVoice={handleVoice}
          onNotice={showToast}
        />
      </div>

      {/* Desktop sidebar */}
      <aside className="hidden w-80 shrink-0 border-l border-line lg:block">
        <Sidebar
          room={room}
          selfId={selfId}
          onToggleLock={() => hostAction("host:lock", { locked: !room.locked })}
          onKick={(userId) => hostAction("host:kick", { userId })}
          onDeleteRoom={deleteRoom}
        />
      </aside>

      {/* Mobile drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Room info">
          <div className="absolute inset-0 bg-black/40" onClick={() => setSidebarOpen(false)} />
          <div className="absolute inset-y-0 right-0 w-[min(22rem,90vw)] shadow-2xl animate-pop-in">
            <Sidebar
              room={room}
              selfId={selfId}
              onClose={() => setSidebarOpen(false)}
              onToggleLock={() => hostAction("host:lock", { locked: !room.locked })}
              onKick={(userId) => hostAction("host:kick", { userId })}
              onDeleteRoom={deleteRoom}
            />
          </div>
        </div>
      )}

      {/* Pickers opened from the attachment menu */}
      <input
        ref={docInput}
        type="file"
        multiple
        accept={DOCUMENT_ACCEPT}
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) sendDocuments(files);
        }}
      />
      <input
        ref={mediaInput}
        type="file"
        accept={ATTACH_ACCEPT}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) handleAttach(file);
        }}
      />
      <input
        ref={audioInput}
        type="file"
        accept={AUDIO_ACCEPT}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) sendAudioFile(file);
        }}
      />

      {modal === "camera" && (
        <CameraModal
          onClose={() => setModal(null)}
          onCapture={(file) => {
            setModal(null);
            handleAttach(file); // on to the usual preview: caption + view once
          }}
        />
      )}
      {modal === "contact" && <ContactModal onClose={() => setModal(null)} onSend={(contact) => sendStructured({ contact })} />}
      {modal === "poll" && <PollModal onClose={() => setModal(null)} onSend={(poll) => sendStructured({ poll })} />}
      {modal === "event" && <EventModal onClose={() => setModal(null)} onSend={(event) => sendStructured({ event })} />}
      {modal === "sticker" && (
        <StickerMaker onClose={() => setModal(null)} onSend={sendSticker} onSendSaved={sendSavedSticker} onNotice={showToast} />
      )}

      {picked && (
        <AttachmentPreview
          file={picked.file}
          kind={picked.kind}
          replyingTo={replyTo ? (replyTo.userId === selfId ? "yourself" : replyTo.name) : null}
          onCancel={() => setPicked(null)}
          onSend={sendPicked}
        />
      )}

      {viewer && <MediaViewer url={viewer.url} viewOnce={viewer.viewOnce} filename={viewer.filename} onClose={closeViewer} />}

      {/* Delete dialog */}
      {deleting && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-5"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-title"
          onClick={() => setDeleting(null)}
          onKeyDown={(e) => e.key === "Escape" && setDeleting(null)}
        >
          <div className="w-full max-w-xs rounded-2xl bg-surface p-5 shadow-2xl animate-pop-in" onClick={(e) => e.stopPropagation()}>
            <h2 id="delete-title" className="font-semibold text-fg">
              Delete message?
            </h2>
            {deleting.userId !== selfId && canDeleteForEveryone && (
              <p className="mt-1 text-sm text-muted">As host, you can delete {deleting.name}&apos;s message for everyone.</p>
            )}
            <div className="mt-5 flex flex-col items-stretch gap-1 text-sm font-semibold">
              {canDeleteForEveryone && (
                <button
                  autoFocus
                  onClick={() => deleteForEveryone(deleting)}
                  className="rounded-lg px-3 py-2.5 text-right text-rose-600 hover:bg-surface-2 dark:text-rose-400"
                >
                  Delete for everyone
                </button>
              )}
              <button
                autoFocus={!canDeleteForEveryone}
                onClick={() => deleteForMe(deleting)}
                className="rounded-lg px-3 py-2.5 text-right text-mint-dark hover:bg-surface-2 dark:text-mint"
              >
                Delete for me
              </button>
              <button onClick={() => setDeleting(null)} className="rounded-lg px-3 py-2.5 text-right text-muted hover:bg-surface-2">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Leave confirmation */}
      {confirmLeave && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-5"
          role="dialog"
          aria-modal="true"
          aria-labelledby="leave-title"
          onClick={() => setConfirmLeave(false)}
          onKeyDown={(e) => e.key === "Escape" && setConfirmLeave(false)}
        >
          <div className="w-full max-w-xs rounded-2xl bg-surface p-5 shadow-2xl animate-pop-in" onClick={(e) => e.stopPropagation()}>
            <h2 id="leave-title" className="font-semibold text-fg">
              Leave {code}?
            </h2>
            <p className="mt-1 text-sm text-muted">
              It leaves your chat list on all your devices.{" "}
              {room.locked ? "The room is locked, so you can't come back unless the host unlocks it." : "You can rejoin later with the code."}
            </p>
            <div className="mt-5 flex justify-end gap-1 text-sm font-semibold">
              <button onClick={() => setConfirmLeave(false)} className="rounded-lg px-3 py-2.5 text-muted hover:bg-surface-2">
                Cancel
              </button>
              <button autoFocus onClick={leave} className="rounded-lg px-3 py-2.5 text-rose-600 hover:bg-surface-2 dark:text-rose-400">
                Leave room
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div
          role="status"
          className="fixed top-20 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-slate-900 px-4 py-2 text-sm text-white shadow-lg animate-pop-in dark:bg-slate-100 dark:text-slate-900"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
