// Media store, in memory only: uploaded bytes live in RAM and go away with their room (or a restart).
const crypto = require('crypto');
const { mediaLimits, documentExtensions } = require('../lib/chat-config.json');

const ROOM_QUOTA = 150 * 1024 * 1024;
const GLOBAL_QUOTA = 500 * 1024 * 1024;
const TICKET_TTL_MS = 2 * 60_000;
// Uploaded but never attached to a message.
const UNCLAIMED_TTL_MS = 10 * 60_000;

const ALLOWED = {
  image: ['image/jpeg', 'image/png', 'image/gif', 'image/webp'],
  video: ['video/mp4', 'video/webm', 'video/quicktime'],
  audio: ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/x-m4a', 'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/vnd.wave', 'audio/aac'],
};
const DOC_EXTENSIONS = new Set(documentExtensions);

/** Make a user-supplied file name safe to store and to put in a header (keeps the extension). */
function cleanName(name) {
  const cleaned = String(name || '')
    .replace(/[\\/\x00-\x1f\x7f"<>:|?*]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  return (cleaned.length > 120 ? cleaned.slice(-120) : cleaned) || 'file';
}

function extensionOf(name) {
  const m = /\.([a-z0-9]{1,8})$/i.exec(String(name || ''));
  return m ? m[1].toLowerCase() : '';
}

/**
 * @typedef {{
 *   id: string, code: string, userId: string, kind: 'image'|'video'|'audio'|'file'|'sticker', mime: string, size: number,
 *   name: string | null,
 *   buffer: Buffer, viewOnce: boolean, claimed: boolean, recipients: Set<string>,
 *   timer: NodeJS.Timeout | null
 * }} MediaRecord
 */

/** @type {Map<string, MediaRecord>} */
const records = new Map();
/** @type {Map<string, {code: string, userId: string, kind: string, mime: string, size: number, viewOnce: boolean, expires: number}>} */
const tickets = new Map();
let totalBytes = 0;

const newId = () => crypto.randomBytes(16).toString('hex');

function baseMime(mime) {
  return String(mime || '').split(';')[0].trim().toLowerCase();
}

function kindOf(mime) {
  const base = baseMime(mime);
  for (const [kind, list] of Object.entries(ALLOWED)) if (list.includes(base)) return kind;
  return null;
}

function roomBytes(code) {
  let n = 0;
  for (const r of records.values()) if (r.code === code) n += r.size;
  return n;
}

/** Check the file really is what it claims to be (so HTML/SVG can't sneak in as an "image"). */
function sniff(buf, mime) {
  const base = baseMime(mime);
  const ascii = (start, end) => buf.subarray(start, end).toString('latin1');
  const startsWith = (...bytes) => bytes.every((b, i) => buf[i] === b);
  if (buf.length < 12) return false;
  switch (base) {
    case 'image/jpeg':
      return startsWith(0xff, 0xd8, 0xff);
    case 'image/png':
      return startsWith(0x89, 0x50, 0x4e, 0x47);
    case 'image/gif':
      return ascii(0, 4) === 'GIF8';
    case 'image/webp':
      return ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP';
    case 'video/mp4':
    case 'audio/mp4':
    case 'audio/x-m4a':
      return ascii(4, 8) === 'ftyp';
    case 'video/quicktime':
      return ['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip'].includes(ascii(4, 8));
    case 'video/webm':
    case 'audio/webm':
      return startsWith(0x1a, 0x45, 0xdf, 0xa3);
    case 'audio/ogg':
      return ascii(0, 4) === 'OggS';
    case 'audio/mpeg':
    case 'audio/mp3':
      return ascii(0, 3) === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0);
    case 'audio/wav':
    case 'audio/x-wav':
    case 'audio/vnd.wave':
      return ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE';
    case 'audio/aac':
      return buf[0] === 0xff && (buf[1] & 0xf6) === 0xf0;
    default:
      return false;
  }
}

/**
 * Step 1 (over the socket, so only seated participants get one): permission to upload one file.
 * `kind` is what the client is sending: 'file' (document), 'sticker', or omitted (photo/video/audio by type).
 */
function issueTicket({ code, userId, mime, size, viewOnce, kind: requested, name }) {
  let kind;
  let storedMime = String(mime || '').slice(0, 100);
  let storedName = null;
  if (requested === 'file') {
    // Documents are judged by extension (browsers often send no type) and always served as downloads.
    const ext = extensionOf(name);
    if (!DOC_EXTENSIONS.has(ext)) {
      return { error: `.${ext || '?'} files can’t be shared. Allowed: ${[...DOC_EXTENSIONS].join(', ')}.` };
    }
    kind = 'file';
    storedMime = 'application/octet-stream';
    storedName = cleanName(name);
  } else if (requested === 'sticker') {
    if (kindOf(mime) !== 'image') return { error: 'Stickers must be PNG, WebP, GIF or JPG images.' };
    kind = 'sticker';
  } else {
    kind = kindOf(mime);
    if (!kind) return { error: 'That file type isn’t supported. Use JPG, PNG, GIF, WebP, MP4, WebM, MOV, MP3, WAV or M4A.' };
    if (kind === 'audio' && name) storedName = cleanName(name); // audio files keep their name; voice notes have none
  }
  if (!Number.isInteger(size) || size <= 0) return { error: 'That file is empty.' };
  const limit = mediaLimits[kind];
  const label = { image: 'photo', video: 'video', audio: 'audio file', file: 'document', sticker: 'sticker' }[kind];
  if (size > limit) return { error: `That ${label} is too large (max ${Math.round(limit / 1024 / 1024)} MB).` };
  if (viewOnce && kind !== 'image') return { error: 'Only photos can be sent as view once.' };
  if (roomBytes(code) + size > ROOM_QUOTA) return { error: 'This room has run out of media space.' };
  if (totalBytes + size > GLOBAL_QUOTA) return { error: 'The server is out of media space. Try again later.' };

  const ticket = newId();
  tickets.set(ticket, {
    code,
    userId,
    kind,
    mime: storedMime,
    name: storedName,
    size,
    viewOnce: Boolean(viewOnce),
    expires: Date.now() + TICKET_TTL_MS,
  });
  return { ticket };
}

/** Step 2 (HTTP): the bytes. Returns the media id. */
function acceptUpload(ticketId, buffer) {
  const t = tickets.get(ticketId);
  tickets.delete(ticketId);
  if (!t || t.expires < Date.now()) return { status: 403, error: 'Upload link expired. Please try again.' };
  if (!Buffer.isBuffer(buffer) || buffer.length !== t.size) return { status: 400, error: 'The upload was incomplete.' };
  // Documents aren't sniffed: they're only ever served as octet-stream attachments.
  if (t.kind !== 'file' && !sniff(buffer, t.mime)) return { status: 415, error: 'That file doesn’t look like a valid ' + t.kind + '.' };
  if (totalBytes + buffer.length > GLOBAL_QUOTA) return { status: 507, error: 'The server is out of media space.' };

  const id = newId();
  const rec = {
    id,
    code: t.code,
    userId: t.userId,
    kind: t.kind,
    mime: t.mime,
    name: t.name,
    size: buffer.length,
    buffer,
    viewOnce: t.viewOnce,
    claimed: false,
    recipients: new Set(),
    timer: setTimeout(() => !rec.claimed && remove(id), UNCLAIMED_TTL_MS),
  };
  records.set(id, rec);
  totalBytes += rec.size;
  return { id };
}

/** Step 3 (socket, message:send): attach an upload to a message. Only the uploader, in the same room, once. */
function claim(id, code, userId) {
  const rec = typeof id === 'string' ? records.get(id) : null;
  if (!rec || rec.claimed || rec.code !== code || rec.userId !== userId || !rec.buffer) return null;
  rec.claimed = true;
  if (rec.timer) clearTimeout(rec.timer);
  rec.timer = null;
  return rec;
}

/** The bytes of a stored file, or null if they're gone. */
function readBytes(rec) {
  return rec.buffer || null;
}

function get(id) {
  return typeof id === 'string' ? records.get(id) || null : null;
}

/** Drop the bytes (keeps nothing). */
function remove(id) {
  const rec = records.get(id);
  if (!rec) return;
  if (rec.timer) clearTimeout(rec.timer);
  totalBytes -= rec.size;
  records.delete(id);
}

function purgeRoom(code) {
  for (const [id, rec] of records) if (rec.code === code) remove(id);
  for (const [t, v] of tickets) if (v.code === code) tickets.delete(t);
}

// Sweep expired tickets now and then.
setInterval(() => {
  const now = Date.now();
  for (const [t, v] of tickets) if (v.expires < now) tickets.delete(t);
}, 60_000).unref();

module.exports = { extensionOf, kindOf, issueTicket, acceptUpload, claim, get, readBytes, remove, purgeRoom, mediaLimits };
