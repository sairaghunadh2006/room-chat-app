// Room store: in memory only. Nothing is written to disk; a restart (or an emptied room) erases it all.
const crypto = require('crypto');
const { emojis, colors } = require('../lib/profile-options.json');
const chatConfig = require('../lib/chat-config.json');
const media = require('./media');

// For QA only: ROOM_TIMER_SCALE=0.001 makes a "1 hour" room last 3.6 s. Never above 1.
const TIMER_SCALE = Math.min(1, Math.max(0.0001, Number(process.env.ROOM_TIMER_SCALE) || 1));
const LIFETIMES = chatConfig.lifetimes;
const DEFAULT_LIFETIME = '24h';

// No 0/O/1/I to keep codes easy to read aloud and type.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 6;
const CODE_PATTERN = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);
const MAX_MESSAGES = 500;
const MAX_NAME = 24;
const MAX_TEXT = chatConfig.maxText;
const REPLY_SNIPPET = 160;
const MAX_ROOMS = 1000;

/** @type {Map<string, Room>} */
const rooms = new Map();

/**
 * @typedef {{ id: string, name: string, emoji: string, color: string }} Profile
 * A participant is a member of the room until they leave or are kicked; being offline doesn't end it.
 * @typedef {Profile & {
 *   sockets: Set<string>, joinedAt: number, lastDelivered: number, lastSeen: number
 * }} Participant
 * @typedef {{
 *   code: string, hostId: string, locked: boolean, createdAt: number, seq: number,
 *   lifetime: string, expiresAt: number | null, claimed: boolean, lastActivity: number,
 *   expiryTimer: NodeJS.Timeout | null, warnTimer: NodeJS.Timeout | null,
 *   participants: Map<string, Participant>, kicked: Set<string>,
 *   messages: object[], emptyTimer: NodeJS.Timeout | null
 * }} Room
 */

function generateCode() {
  for (let attempt = 0; attempt < 50; attempt++) {
    const bytes = crypto.randomBytes(CODE_LENGTH);
    let code = '';
    for (const b of bytes) code += CODE_ALPHABET[b % CODE_ALPHABET.length];
    if (!rooms.has(code)) return code;
  }
  throw new Error('Could not generate a unique room code');
}

function normalizeCode(code) {
  return typeof code === 'string' ? code.trim().toUpperCase() : '';
}

function isValidCode(code) {
  return CODE_PATTERN.test(code);
}

/** Validates and cleans a profile sent by a client. Returns null if invalid. */
function sanitizeProfile(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  const name = typeof raw.name === 'string' ? raw.name.trim().replace(/\s+/g, ' ') : '';
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) return null;
  if (name.length < 1 || name.length > MAX_NAME) return null;
  return {
    id,
    name,
    emoji: emojis.includes(raw.emoji) ? raw.emoji : emojis[0],
    color: colors.includes(raw.color) ? raw.color : colors[0],
  };
}

function normalizeLifetime(value) {
  return Object.prototype.hasOwnProperty.call(LIFETIMES, value) ? value : DEFAULT_LIFETIME;
}

/** Milliseconds a lifetime lasts (scaled for QA), or null for persistent. */
function lifetimeMs(lifetime) {
  const ms = LIFETIMES[lifetime];
  return ms ? Math.round(ms * TIMER_SCALE) : null;
}

function createRoom(hostId, lifetimeInput) {
  if (rooms.size >= MAX_ROOMS) throw new Error('Server is at capacity, try again later');
  const code = generateCode();
  const lifetime = normalizeLifetime(lifetimeInput);
  const ms = lifetimeMs(lifetime);
  const now = Date.now();
  /** @type {Room} */
  const room = {
    code,
    hostId,
    locked: false,
    createdAt: now,
    lifetime,
    expiresAt: ms ? now + ms : null,
    claimed: false, // becomes true once the creator has entered
    lastActivity: now,
    expiryTimer: null,
    warnTimer: null,
    seq: 0, // increases with every message; read receipts are watermarks against it
    participants: new Map(),
    kicked: new Set(),
    messages: [],
    emptyTimer: null,
  };
  rooms.set(code, room);
  return room;
}

function allRooms() {
  return [...rooms.values()];
}

function getRoom(code) {
  return rooms.get(normalizeCode(code)) || null;
}

function deleteRoom(code) {
  const room = rooms.get(code);
  if (!room) return;
  if (room.emptyTimer) clearTimeout(room.emptyTimer);
  if (room.expiryTimer) clearTimeout(room.expiryTimer);
  if (room.warnTimer) clearTimeout(room.warnTimer);
  media.purgeRoom(code);
  rooms.delete(code);
}

function addMessage(room, message) {
  message.seq = ++room.seq;
  room.lastActivity = message.ts || Date.now();
  room.messages.push(message);
  if (room.messages.length > MAX_MESSAGES) {
    const dropped = room.messages.splice(0, room.messages.length - MAX_MESSAGES);
    for (const m of dropped) if (m.media) media.remove(m.media.id);
  }
  return message;
}

function systemMessage(room, text) {
  return addMessage(room, {
    id: crypto.randomUUID(),
    type: 'system',
    text,
    ts: Date.now(),
  });
}

function findMessage(room, id) {
  if (typeof id !== 'string') return null;
  for (let i = room.messages.length - 1; i >= 0; i--) if (room.messages[i].id === id) return room.messages[i];
  return null;
}

function formatDuration(sec) {
  const s = Math.max(0, Math.round(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** One-line text for a message, used in reply quotes (mirrors lib/messagePreview.ts on the client). */
function previewText(m) {
  if (m.contact) return `👤 ${m.contact.name}`;
  if (m.poll) return `📊 Poll: ${m.poll.question}`;
  if (m.event) return `📅 ${m.event.title}`;
  if (!m.media) return m.text;
  const { kind, viewOnce, duration, voice, name } = m.media;
  if (kind === 'sticker') return '🏷️ Sticker';
  if (kind === 'file') return `📄 ${name || 'Document'}`;
  if (kind === 'audio') return voice ? `🎤 Voice message (${formatDuration(duration)})` : `🎵 ${name || 'Audio'}`;
  if (viewOnce) return '📷 View once photo';
  const label = kind === 'video' ? '🎥 Video' : '📷 Photo';
  return m.text ? `${label.slice(0, 2)} ${m.text}` : label;
}

/** Snapshot of a message for quoting in a reply (clients prefer the live original when they have it). */
function replySnapshot(room, replyToId) {
  const original = findMessage(room, replyToId);
  if (!original || original.type !== 'user' || original.deleted) return null;
  return {
    id: original.id,
    userId: original.userId,
    name: original.name,
    color: original.color,
    text: previewText(original).slice(0, REPLY_SNIPPET),
  };
}

/** `extra` carries at most one of: media, contact, poll, event. */
function userMessage(room, participant, text, clientId, replyTo, extra = {}) {
  return addMessage(room, {
    id: crypto.randomUUID(),
    clientId: typeof clientId === 'string' ? clientId.slice(0, 64) : null,
    type: 'user',
    userId: participant.id,
    name: participant.name,
    emoji: participant.emoji,
    color: participant.color,
    text,
    ts: Date.now(),
    replyTo: replyTo || null,
    reactions: {}, // userId -> emoji (one reaction per person)
    editedAt: null,
    deleted: false,
    media: extra.media || null,
    contact: extra.contact || null,
    poll: extra.poll || null,
    event: extra.event || null,
  });
}

/** If the host is gone, hand the room to the longest-standing participant. Returns the new host or null. */
function ensureHost(room) {
  if (room.participants.has(room.hostId)) return null;
  const next = [...room.participants.values()].sort((a, b) => a.joinedAt - b.joinedAt)[0];
  if (!next) return null;
  room.hostId = next.id;
  return next;
}

/** Public, serializable view of a room (no socket ids, timers or kick list). */
function publicRoom(room) {
  return {
    code: room.code,
    hostId: room.hostId,
    locked: room.locked,
    createdAt: room.createdAt,
    lifetime: room.lifetime,
    expiresAt: room.expiresAt,
    participants: [...room.participants.values()]
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .map(({ id, name, emoji, color, joinedAt, sockets, lastDelivered, lastSeen }) => ({
        id,
        name,
        emoji,
        color,
        joinedAt,
        online: sockets.size > 0,
        lastDelivered,
        lastSeen,
      })),
  };
}

/** Messages from others this member hasn't seen yet. */
function unreadFor(room, userId) {
  const p = room.participants.get(userId);
  if (!p) return 0;
  let n = 0;
  for (let i = room.messages.length - 1; i >= 0; i--) {
    const m = room.messages[i];
    if (m.seq <= p.lastSeen) break;
    if (m.type === 'user' && m.userId !== userId && !m.deleted) n++;
  }
  return n;
}

/** The latest message, as one line, for chat lists. */
function lastMessageInfo(room) {
  const m = room.messages[room.messages.length - 1];
  if (!m) return null;
  return {
    id: m.id,
    seq: m.seq,
    ts: m.ts,
    type: m.type,
    userId: m.type === 'user' ? m.userId : null,
    name: m.type === 'user' ? m.name : null,
    text: m.type === 'user' ? (m.deleted ? 'This message was deleted' : previewText(m)) : m.text,
    deleted: Boolean(m.deleted),
  };
}

/** One room as a member sees it in their chat list. */
function summary(room, userId) {
  return {
    code: room.code,
    hostId: room.hostId,
    locked: room.locked,
    lifetime: room.lifetime,
    expiresAt: room.expiresAt,
    members: room.participants.size,
    online: [...room.participants.values()].filter((p) => p.sockets.size > 0).length,
    last: lastMessageInfo(room),
    lastActivity: room.lastActivity,
    unread: unreadFor(room, userId),
  };
}

module.exports = {
  allRooms,
  summary,
  lastMessageInfo,
  MAX_TEXT,
  MAX_VOICE_SECONDS: chatConfig.maxVoiceSeconds,
  TIMER_SCALE,
  normalizeLifetime,
  formatDuration,
  REACTIONS: chatConfig.reactions,
  EDIT_WINDOW_MS: chatConfig.editWindowMs,
  findMessage,
  replySnapshot,
  normalizeCode,
  isValidCode,
  sanitizeProfile,
  createRoom,
  getRoom,
  deleteRoom,
  systemMessage,
  userMessage,
  ensureHost,
  publicRoom,
};
