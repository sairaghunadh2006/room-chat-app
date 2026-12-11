const rooms = require('./rooms');
const media = require('./media');
const { isSingleEmoji } = require('./emoji');
const structured = require('./structured');

// A freshly created room is discarded if its creator never enters it.
const UNCLAIMED_ROOM_TTL_MS = 2 * 60_000;
// Simple per-socket flood control for sends and edits.
const RATE_WINDOW_MS = 5_000;
const RATE_MAX_ACTIONS = 12;
// Rooms live in memory only and are erased once nobody in them is connected. The short grace period
// covers a page refresh or a network blip (the socket drops and comes straight back).
const EMPTY_ROOM_GRACE_MS = Math.max(0, Number(process.env.ROOM_EMPTY_GRACE_MS ?? 15_000) || 0);
const WARN_BEFORE_EXPIRY_MS = 5 * 60_000;
const WAVEFORM_BARS = 64;
const MAX_SYNC_ROOMS = 200;

/** Always reply through the ack callback if the client gave one. */
function reply(ack, payload) {
  if (typeof ack === 'function') ack(payload);
}

function fail(ack, error, extra = {}) {
  reply(ack, { ok: false, error, ...extra });
}

function cleanText(raw) {
  return typeof raw === 'string' ? raw.trim() : '';
}

function textError(text) {
  if (!text) return 'Message is empty.';
  if (text.length > rooms.MAX_TEXT) return `Messages are limited to ${rooms.MAX_TEXT} characters.`;
  return null;
}

const clampInt = (n, min, max) => (Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : null);

/** What clients see about an attachment. Dimensions/duration/waveform come from the sender, so clamp them. */
function publicMediaInfo(rec, meta) {
  const info = {
    id: rec.id,
    kind: rec.kind,
    mime: rec.mime,
    size: rec.size,
    width: clampInt(meta.width, 1, 20000),
    height: clampInt(meta.height, 1, 20000),
    duration: null,
    waveform: null,
    viewOnce: rec.viewOnce,
    openedBy: [],
    expired: false,
    // Documents and audio files keep their original (sanitized) name; voice notes are recorded in-app.
    name: rec.name,
    voice: rec.kind === 'audio' && !rec.name,
  };
  if (rec.kind === 'audio' || rec.kind === 'video') {
    info.duration = clampInt(meta.duration, 0, info.voice ? rooms.MAX_VOICE_SECONDS + 5 : 24 * 3600);
  }
  if (info.voice && Array.isArray(meta.waveform)) {
    info.waveform = meta.waveform.slice(0, WAVEFORM_BARS).map((v) => clampInt(Number(v), 0, 100) ?? 0);
  }
  return info;
}

/**
 * One connection can be in many rooms at once (WhatsApp-style chat list). Every room event names its
 * room with `code`; everything broadcast to a room carries `code` too, so clients can route it.
 * People stay members of a room while offline: only leaving or being removed ends membership.
 *
 * @param {import('socket.io').Server} io
 */
function registerSocketHandlers(io) {
  const broadcastState = (room) => io.to(room.code).emit('room:state', rooms.publicRoom(room));
  const broadcastMessage = (room, message) => io.to(room.code).emit('message:new', { ...message, code: room.code });
  const broadcastUpdate = (room, message) => io.to(room.code).emit('message:updated', { ...message, code: room.code });
  const broadcastReceipt = (room, p) =>
    io.to(room.code).emit('receipt:update', { code: room.code, userId: p.id, lastDelivered: p.lastDelivered, lastSeen: p.lastSeen });
  const stopTyping = (room, userId) => io.to(room.code).emit('typing', { code: room.code, userId, typing: false });
  const socketsOf = (participant) => [...participant.sockets].map((id) => io.sockets.sockets.get(id)).filter(Boolean);

  /** Detach every connection of a member from a room's channel (they stop getting its events). */
  function detachAll(room, participant) {
    for (const s of socketsOf(participant)) {
      s.leave(room.code);
      s.data.rooms.delete(room.code);
    }
    participant.sockets.clear();
  }

  /** End someone's membership: host hand-off, notice to the room. The room itself stays. */
  function removeParticipant(room, userId, systemText) {
    const p = room.participants.get(userId);
    if (!p) return;
    detachAll(room, p);
    room.participants.delete(userId);
    if (closeIfEmpty(room)) return;
    stopTyping(room, userId);
    if (systemText) broadcastMessage(room, rooms.systemMessage(room, systemText));
    const newHost = rooms.ensureHost(room);
    if (newHost) broadcastMessage(room, rooms.systemMessage(room, `${newHost.name} is now the host`));
    broadcastState(room);
  }

  const anyoneOnline = (room) => [...room.participants.values()].some((p) => p.sockets.size > 0);

  /**
   * Nobody left in the room, or nobody connected: erase it from memory. With no members it goes at
   * once; with members who are all offline it waits EMPTY_ROOM_GRACE_MS for one of them to come back.
   * Returns true if the room is gone (or about to go).
   */
  function closeIfEmpty(room) {
    if (room.participants.size === 0) {
      rooms.deleteRoom(room.code);
      return true;
    }
    if (anyoneOnline(room)) return false;
    if (room.emptyTimer) clearTimeout(room.emptyTimer);
    room.emptyTimer = setTimeout(() => {
      room.emptyTimer = null;
      if (rooms.getRoom(room.code) === room && !anyoneOnline(room)) closeRoom(room, 'room:deleted');
    }, EMPTY_ROOM_GRACE_MS);
    return true;
  }

  /** Close a room for everyone (self-destruct, host delete, everyone gone) and erase it. */
  function closeRoom(room, event) {
    io.to(room.code).emit(event, { code: room.code });
    for (const p of room.participants.values()) detachAll(room, p);
    rooms.deleteRoom(room.code);
  }

  function scheduleExpiry(room) {
    if (!room.expiresAt) return;
    const left = room.expiresAt - Date.now();
    const warnIn = left - WARN_BEFORE_EXPIRY_MS * rooms.TIMER_SCALE;
    if (warnIn > 0) {
      room.warnTimer = setTimeout(() => {
        broadcastMessage(room, rooms.systemMessage(room, '⏱ This room will self-destruct in 5 minutes'));
      }, warnIn);
    }
    room.expiryTimer = setTimeout(() => closeRoom(room, 'room:expired'), Math.max(0, left));
  }

  function rateLimited(socket) {
    const now = Date.now();
    socket.data.actions = socket.data.actions.filter((t) => now - t < RATE_WINDOW_MS);
    if (socket.data.actions.length >= RATE_MAX_ACTIONS) return true;
    socket.data.actions.push(now);
    return false;
  }

  io.on('connection', (socket) => {
    socket.data.userId = null;
    socket.data.rooms = new Set();
    socket.data.actions = [];
    socket.data.lastTypingAt = 0;

    /** The room an event is about: its `code`, or (older clients) the only room this socket is in. */
    function codeOf(payload) {
      if (payload && payload.code) return rooms.normalizeCode(payload.code);
      return socket.data.rooms.size === 1 ? [...socket.data.rooms][0] : null;
    }

    /** The room + member this socket acts as for an event, or null if it isn't in that room. */
    function seatFor(payload) {
      const code = codeOf(payload);
      if (!code || !socket.data.rooms.has(code)) return null;
      const room = rooms.getRoom(code);
      const participant = room && room.participants.get(socket.data.userId);
      if (!participant || !participant.sockets.has(socket.id)) return null;
      return { room, participant };
    }

    /** A connection speaks for one person. It may switch only while it's in no rooms. */
    function claimIdentity(profile) {
      if (socket.data.userId && socket.data.userId !== profile.id && socket.data.rooms.size > 0) return false;
      socket.data.userId = profile.id;
      return true;
    }

    /** Put this connection in a room's channel as `participant`. Returns true if they just came online. */
    function attach(room, participant) {
      const cameOnline = participant.sockets.size === 0;
      if (room.claimed && room.emptyTimer) {
        // Someone came back before the room was erased.
        clearTimeout(room.emptyTimer);
        room.emptyTimer = null;
      }
      participant.sockets.add(socket.id);
      socket.join(room.code);
      socket.data.rooms.add(room.code);
      return cameOnline;
    }

    const on = (event, handler) => socket.on(event, handler);

    on('room:create', (payload, ack) => {
      // Accepts { profile, lifetime } (or a bare profile from older clients).
      const rawProfile = payload && payload.profile ? payload.profile : payload;
      const profile = rooms.sanitizeProfile(rawProfile);
      if (!profile) return fail(ack, 'Please enter a display name (1–24 characters).');
      try {
        const room = rooms.createRoom(profile.id, payload && payload.lifetime);
        room.emptyTimer = setTimeout(() => {
          if (!room.claimed) rooms.deleteRoom(room.code);
        }, UNCLAIMED_ROOM_TTL_MS);
        scheduleExpiry(room);
        reply(ack, { ok: true, code: room.code, lifetime: room.lifetime, expiresAt: room.expiresAt });
      } catch (err) {
        fail(ack, err.message);
      }
    });

    /** Enter (or re-open) a room: becomes a member if needed, and gets the full history. */
    on('room:join', (payload, ack) => {
      const code = rooms.normalizeCode(payload && payload.code);
      const profile = rooms.sanitizeProfile(payload && payload.profile);
      if (!rooms.isValidCode(code)) return fail(ack, 'Room codes are 6 letters or numbers.');
      if (!profile) return fail(ack, 'Please enter a display name (1–24 characters).');
      if (!claimIdentity(profile)) return fail(ack, 'This connection is already signed in as someone else.');

      const room = rooms.getRoom(code);
      if (!room) return fail(ack, 'That room does not exist or has closed.', { reason: 'gone' });
      if (room.kicked.has(profile.id)) return fail(ack, 'You were removed from this room by the host.', { reason: 'kicked' });

      const existing = room.participants.get(profile.id);
      if (!existing && room.locked && profile.id !== room.hostId) {
        return fail(ack, 'This room is locked by the host.', { reason: 'locked' });
      }
      if (room.emptyTimer) {
        clearTimeout(room.emptyTimer);
        room.emptyTimer = null;
      }

      let joinMessage = null;
      if (existing) {
        // Coming back (refresh, another tab, another day): same membership, maybe a new name/avatar.
        Object.assign(existing, { name: profile.name, emoji: profile.emoji, color: profile.color });
      } else {
        joinMessage = rooms.systemMessage(room, `${profile.name} joined`);
        room.participants.set(profile.id, {
          ...profile,
          sockets: new Set(),
          joinedAt: Date.now(),
          lastDelivered: 0,
          lastSeen: 0,
        });
      }
      // Someone entering a room whose host has left takes over hosting. Not before the creator
      // has entered once, so an early guest can't grab a brand-new room.
      if (room.claimed && !room.participants.has(room.hostId)) {
        const newHost = rooms.ensureHost(room);
        if (newHost && room.participants.size > 1) broadcastMessage(room, rooms.systemMessage(room, `${newHost.name} is now the host`));
      }
      if (profile.id === room.hostId) room.claimed = true;
      room.lastActivity = Date.now();

      // The history in the join reply counts as delivered.
      const seat = room.participants.get(profile.id);
      seat.lastDelivered = room.seq;
      attach(room, seat);

      reply(ack, { ok: true, room: rooms.publicRoom(room), messages: room.messages, summary: rooms.summary(room, profile.id) });
      if (joinMessage) socket.to(code).emit('message:new', { ...joinMessage, code });
      broadcastState(room);
      broadcastReceipt(room, seat);
    });

    /**
     * After (re)connecting: reattach this connection to every room the person is a member of, so they get
     * live messages from all of them. Never creates a membership. Replies with a summary per room
     * (last message, unread count) and the rooms that are gone.
     */
    on('rooms:sync', (payload, ack) => {
      const profile = rooms.sanitizeProfile(payload && payload.profile);
      if (!profile) return fail(ack, 'Please enter a display name (1–24 characters).');
      if (!claimIdentity(profile)) return fail(ack, 'This connection is already signed in as someone else.');
      const codes = Array.isArray(payload.codes) ? [...new Set(payload.codes.map(rooms.normalizeCode))].slice(0, MAX_SYNC_ROOMS) : [];
      const summaries = [];
      const gone = [];
      for (const code of codes) {
        const room = rooms.isValidCode(code) ? rooms.getRoom(code) : null;
        if (!room) {
          gone.push({ code, reason: 'gone' });
          continue;
        }
        if (room.kicked.has(profile.id)) {
          gone.push({ code, reason: 'kicked' });
          continue;
        }
        const p = room.participants.get(profile.id);
        if (!p) {
          gone.push({ code, reason: 'left' });
          continue;
        }
        Object.assign(p, { name: profile.name, emoji: profile.emoji, color: profile.color });
        const cameOnline = attach(room, p);
        if (p.lastDelivered < room.seq) {
          p.lastDelivered = room.seq; // everything up to now has reached this person's device
          broadcastReceipt(room, p);
        }
        if (cameOnline) broadcastState(room);
        summaries.push(rooms.summary(room, profile.id));
      }
      reply(ack, { ok: true, rooms: summaries, gone });
    });

    on('media:ticket', (payload, ack) => {
      const seat = seatFor(payload);
      if (!seat) return fail(ack, 'You are not in this room.');
      if (rateLimited(socket)) return fail(ack, 'Slow down a little.');
      const res = media.issueTicket({
        code: seat.room.code,
        userId: seat.participant.id,
        mime: payload && payload.mime,
        size: payload && payload.size,
        viewOnce: Boolean(payload && payload.viewOnce),
        kind: payload && payload.kind,
        name: payload && typeof payload.name === 'string' ? payload.name : null,
      });
      if (res.error) return fail(ack, res.error);
      reply(ack, { ok: true, ticket: res.ticket });
    });

    on('message:send', (payload, ack) => {
      const seat = seatFor(payload);
      if (!seat) return fail(ack, 'You are not in this room.');
      const { room, participant } = seat;
      const text = cleanText(payload && payload.text);

      // Structured messages: a contact card, a poll or an event (no text body).
      const extra = {};
      for (const [key, sanitize] of [
        ['contact', structured.sanitizeContact],
        ['poll', structured.sanitizePoll],
        ['event', structured.sanitizeEvent],
      ]) {
        if (payload && payload[key]) {
          const res = sanitize(payload[key]);
          if (res.error) return fail(ack, res.error);
          extra[key] = res.value;
        }
      }
      if (Object.keys(extra).length > 1 || (Object.keys(extra).length && payload.media)) {
        return fail(ack, 'Send one thing at a time.');
      }
      const isStructured = Object.keys(extra).length === 1;

      let mediaInfo = null;
      if (isStructured) {
        // nothing else to check
      } else if (payload && payload.media) {
        if (text.length > rooms.MAX_TEXT) return fail(ack, `Captions are limited to ${rooms.MAX_TEXT} characters.`);
        const rec = media.claim(payload.media.id, room.code, participant.id);
        if (!rec) return fail(ack, 'That upload is no longer available. Please try again.');
        mediaInfo = publicMediaInfo(rec, payload.media);
        // View-once photos can be opened by the room's members at the time, minus the sender.
        if (rec.viewOnce) for (const id of room.participants.keys()) if (id !== participant.id) rec.recipients.add(id);
      } else {
        const err = textError(text);
        if (err) return fail(ack, err);
      }
      if (rateLimited(socket)) {
        if (mediaInfo) media.remove(mediaInfo.id);
        return fail(ack, 'Slow down a little.');
      }

      const replyTo = payload.replyToId ? rooms.replySnapshot(room, payload.replyToId) : null;
      // Voice notes, audio files, stickers, view-once photos and structured messages have no caption.
      const captionless =
        isStructured || (mediaInfo && (mediaInfo.kind === 'audio' || mediaInfo.kind === 'sticker' || mediaInfo.viewOnce));
      const body = captionless ? '' : text;
      if (mediaInfo) extra.media = mediaInfo;
      const message = rooms.userMessage(room, participant, body, payload.clientId, replyTo, extra);
      // The sender has obviously seen their own message.
      participant.lastDelivered = participant.lastSeen = message.seq;
      socket.to(room.code).emit('message:new', { ...message, code: room.code });
      socket.to(room.code).emit('typing', { code: room.code, userId: participant.id, typing: false });
      reply(ack, { ok: true, message });
      broadcastReceipt(room, participant);
    });

    on('message:edit', (payload, ack) => {
      const seat = seatFor(payload);
      if (!seat) return fail(ack, 'You are not in this room.');
      const message = rooms.findMessage(seat.room, payload && payload.messageId);
      if (!message || message.type !== 'user') return fail(ack, 'That message is no longer available.');
      if (message.userId !== seat.participant.id) return fail(ack, 'You can only edit your own messages.');
      if (message.deleted) return fail(ack, 'That message was deleted.');
      if (message.media || message.contact || message.poll || message.event) {
        return fail(ack, 'Only text messages can be edited.');
      }
      if (Date.now() - message.ts > rooms.EDIT_WINDOW_MS) return fail(ack, 'Messages can only be edited for 15 minutes.');
      const text = cleanText(payload.text);
      const err = textError(text);
      if (err) return fail(ack, err);
      if (rateLimited(socket)) return fail(ack, 'Slow down a little.');

      if (text !== message.text) {
        message.text = text;
        message.editedAt = Date.now();
        broadcastUpdate(seat.room, message);
      }
      reply(ack, { ok: true, message });
    });

    on('message:delete', (payload, ack) => {
      const seat = seatFor(payload);
      if (!seat) return fail(ack, 'You are not in this room.');
      const { room, participant } = seat;
      const message = rooms.findMessage(room, payload && payload.messageId);
      if (!message || message.type !== 'user') return fail(ack, 'That message is no longer available.');
      const isHost = room.hostId === participant.id;
      if (message.userId !== participant.id && !isHost) return fail(ack, 'You can only delete your own messages.');

      if (!message.deleted) {
        if (message.media) media.remove(message.media.id);
        Object.assign(message, {
          deleted: true,
          text: '',
          replyTo: null,
          reactions: {},
          editedAt: null,
          media: null,
          contact: null,
          poll: null,
          event: null,
        });
        broadcastUpdate(room, message);
      }
      reply(ack, { ok: true });
    });

    // View-once photos are never served over HTTP: the bytes come back in this reply, once per person.
    on('media:open', (payload, ack) => {
      const seat = seatFor(payload);
      if (!seat) return fail(ack, 'You are not in this room.');
      const { room, participant } = seat;
      const message = rooms.findMessage(room, payload && payload.messageId);
      const info = message && message.type === 'user' && !message.deleted ? message.media : null;
      if (!info || !info.viewOnce) return fail(ack, 'That photo is no longer available.');
      if (message.userId === participant.id) return fail(ack, 'You can’t open your own view-once photo.');
      if (info.openedBy.includes(participant.id)) return fail(ack, 'You already opened this photo.');
      const rec = media.get(info.id);
      const bytes = rec && rec.recipients.has(participant.id) ? media.readBytes(rec) : null;
      if (!bytes) return fail(ack, 'This photo was sent before you joined, so you can’t open it.');

      info.openedBy.push(participant.id);
      reply(ack, { ok: true, mime: rec.mime, data: bytes });

      // Once every recipient still in the room has opened it, erase it.
      const pending = [...rec.recipients].filter((id) => room.participants.has(id) && !info.openedBy.includes(id));
      if (pending.length === 0) {
        media.remove(rec.id);
        info.expired = true;
      }
      broadcastUpdate(room, message);
    });

    on('message:react', (payload, ack) => {
      const seat = seatFor(payload);
      if (!seat) return fail(ack, 'You are not in this room.');
      const message = rooms.findMessage(seat.room, payload && payload.messageId);
      if (!message || message.type !== 'user' || message.deleted) return fail(ack, 'That message is no longer available.');
      const emoji = payload.emoji;
      // Any single emoji (the quick bar or the full picker); null clears.
      if (emoji !== null && !isSingleEmoji(emoji)) return fail(ack, 'Reactions must be a single emoji.');

      const uid = seat.participant.id;
      // Same emoji again (or null) removes it; a different one replaces it.
      if (emoji === null || message.reactions[uid] === emoji) delete message.reactions[uid];
      else message.reactions[uid] = emoji;
      broadcastUpdate(seat.room, message);
      reply(ack, { ok: true });
    });

    on('poll:vote', (payload, ack) => {
      const seat = seatFor(payload);
      if (!seat) return fail(ack, 'You are not in this room.');
      const message = rooms.findMessage(seat.room, payload && payload.messageId);
      const poll = message && !message.deleted ? message.poll : null;
      if (!poll) return fail(ack, 'That poll is no longer available.');
      const ids = Array.isArray(payload.optionIds) ? [...new Set(payload.optionIds)] : null;
      if (!ids || ids.some((id) => !poll.options.some((o) => o.id === id))) return fail(ack, 'Unknown poll option.');
      if (!poll.multiple && ids.length > 1) return fail(ack, 'This poll allows only one answer.');
      if (rateLimited(socket)) return fail(ack, 'Slow down a little.');

      // The vote replaces this person's previous choice(s); an empty list withdraws it.
      const uid = seat.participant.id;
      for (const o of poll.options) {
        o.votes = o.votes.filter((v) => v !== uid);
        if (ids.includes(o.id)) o.votes.push(uid);
      }
      broadcastUpdate(seat.room, message);
      reply(ack, { ok: true });
    });

    on('event:rsvp', (payload, ack) => {
      const seat = seatFor(payload);
      if (!seat) return fail(ack, 'You are not in this room.');
      const message = rooms.findMessage(seat.room, payload && payload.messageId);
      const event = message && !message.deleted ? message.event : null;
      if (!event) return fail(ack, 'That event is no longer available.');
      const status = payload.status;
      if (status !== null && !structured.RSVP.includes(status)) return fail(ack, 'Unknown RSVP.');
      if (rateLimited(socket)) return fail(ack, 'Slow down a little.');

      const uid = seat.participant.id;
      if (status === null) delete event.rsvps[uid];
      else event.rsvps[uid] = status;
      broadcastUpdate(seat.room, message);
      reply(ack, { ok: true });
    });

    socket.on('typing', (payload) => {
      const seat = seatFor(payload);
      if (!seat) return;
      const typing = Boolean(payload && payload.typing);
      const now = Date.now();
      // Clients re-send "typing" every few seconds; ignore anything faster than that.
      if (typing && now - socket.data.lastTypingAt < 1000) return;
      if (typing) socket.data.lastTypingAt = now;
      socket.to(seat.room.code).emit('typing', { code: seat.room.code, userId: seat.participant.id, typing });
    });

    on('receipt', (payload) => {
      const seat = seatFor(payload);
      if (!seat || !payload) return;
      const { room, participant } = seat;
      const clamp = (n) => (Number.isInteger(n) && n > 0 ? Math.min(n, room.seq) : 0);
      const seen = clamp(payload.seen);
      const delivered = Math.max(clamp(payload.delivered), seen);
      let changed = false;
      if (delivered > participant.lastDelivered) {
        participant.lastDelivered = delivered;
        changed = true;
      }
      if (seen > participant.lastSeen) {
        participant.lastSeen = seen;
        changed = true;
      }
      // Also reaches this person's other tabs, which clear the room's unread badge.
      if (changed) broadcastReceipt(room, participant);
    });

    on('host:lock', (payload, ack) => {
      const seat = seatFor(payload);
      if (!seat) return fail(ack, 'You are not in this room.');
      const { room, participant } = seat;
      if (room.hostId !== participant.id) return fail(ack, 'Only the host can do that.');
      const locked = Boolean(payload && payload.locked);
      if (room.locked !== locked) {
        room.locked = locked;
        broadcastMessage(room, rooms.systemMessage(room, locked ? 'The host locked the room' : 'The host unlocked the room'));
        broadcastState(room);
      }
      reply(ack, { ok: true });
    });

    on('host:kick', (payload, ack) => {
      const seat = seatFor(payload);
      if (!seat) return fail(ack, 'You are not in this room.');
      const { room, participant } = seat;
      if (room.hostId !== participant.id) return fail(ack, 'Only the host can do that.');
      const targetId = payload && payload.userId;
      if (targetId === participant.id) return fail(ack, "You can't remove yourself.");
      const target = room.participants.get(targetId);
      if (!target) return fail(ack, 'That person is no longer here.');

      room.kicked.add(target.id);
      for (const s of socketsOf(target)) s.emit('room:kicked', { code: room.code });
      removeParticipant(room, target.id, `${target.name} was removed by the host`);
      reply(ack, { ok: true });
    });

    /** The host ends the room for everyone: all messages and files are erased. */
    on('host:delete', (payload, ack) => {
      const seat = seatFor(payload);
      if (!seat) return fail(ack, 'You are not in this room.');
      if (seat.room.hostId !== seat.participant.id) return fail(ack, 'Only the host can do that.');
      reply(ack, { ok: true });
      closeRoom(seat.room, 'room:deleted');
    });

    /** Leave for good (not just close the tab): membership ends, on every device of this person. */
    on('room:leave', (payload, ack) => {
      const seat = seatFor(payload);
      if (!seat) return reply(ack, { ok: true });
      const { room, participant } = seat;
      for (const s of socketsOf(participant)) if (s.id !== socket.id) s.emit('room:left', { code: room.code });
      removeParticipant(room, participant.id, `${participant.name} left`);
      reply(ack, { ok: true });
    });

    socket.on('disconnect', () => {
      // Offline, not gone: membership stays until they leave. A room nobody is connected to is erased.
      for (const code of socket.data.rooms) {
        const room = rooms.getRoom(code);
        const participant = room && room.participants.get(socket.data.userId);
        if (!participant || !participant.sockets.delete(socket.id)) continue;
        if (participant.sockets.size === 0) {
          if (closeIfEmpty(room)) continue;
          stopTyping(room, participant.id);
          broadcastState(room);
        }
      }
      socket.data.rooms.clear();
    });
  });
}

module.exports = { registerSocketHandlers };
