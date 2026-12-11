// Validation for structured messages: contact cards, polls and events.
const { poll: POLL, event: EVENT, contact: CONTACT } = require('../lib/chat-config.json');

const RSVP = ['going', 'maybe', 'no'];
const YEAR_MS = 365 * 24 * 60 * 60_000;

/** Trim, collapse whitespace (optionally keep newlines), drop control characters. */
function cleanLine(value, max, { multiline = false } = {}) {
  if (typeof value !== 'string') return '';
  let s = value.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');
  s = multiline ? s.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n') : s.replace(/\s+/g, ' ');
  s = s.trim();
  return s.length > max ? null : s; // null = too long (reported, not silently cut)
}

function sanitizeContact(raw) {
  if (!raw || typeof raw !== 'object') return { error: 'Missing contact.' };
  const name = cleanLine(raw.name, CONTACT.maxName);
  const handle = cleanLine(raw.handle, CONTACT.maxHandle);
  if (!name) return { error: `Contact name is required (max ${CONTACT.maxName} characters).` };
  if (!handle) return { error: `Phone number or handle is required (max ${CONTACT.maxHandle} characters).` };
  return { value: { name, handle } };
}

function sanitizePoll(raw) {
  if (!raw || typeof raw !== 'object') return { error: 'Missing poll.' };
  const question = cleanLine(raw.question, POLL.maxQuestion);
  if (!question) return { error: `The poll needs a question (max ${POLL.maxQuestion} characters).` };
  if (!Array.isArray(raw.options)) return { error: 'The poll needs options.' };
  const seen = new Set();
  const options = [];
  for (const o of raw.options) {
    const text = cleanLine(o, POLL.maxOption);
    if (text === null) return { error: `Poll options are limited to ${POLL.maxOption} characters.` };
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) return { error: `“${text}” is listed twice.` };
    seen.add(key);
    options.push({ id: `o${options.length}`, text, votes: [] });
  }
  if (options.length < POLL.minOptions) return { error: `A poll needs at least ${POLL.minOptions} options.` };
  if (options.length > POLL.maxOptions) return { error: `A poll can have at most ${POLL.maxOptions} options.` };
  return { value: { question, options, multiple: Boolean(raw.multiple) } };
}

/** Only plain http(s) links become clickable; anything else stays text (no javascript: URLs). */
function linkFrom(location) {
  try {
    const url = new URL(location);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

function sanitizeEvent(raw) {
  if (!raw || typeof raw !== 'object') return { error: 'Missing event.' };
  const title = cleanLine(raw.title, EVENT.maxTitle);
  if (!title) return { error: `The event needs a name (max ${EVENT.maxTitle} characters).` };
  const description = cleanLine(raw.description ?? '', EVENT.maxDescription, { multiline: true });
  if (description === null) return { error: `Descriptions are limited to ${EVENT.maxDescription} characters.` };
  const location = cleanLine(raw.location ?? '', EVENT.maxLocation);
  if (location === null) return { error: `Locations are limited to ${EVENT.maxLocation} characters.` };
  const startsAt = Number(raw.startsAt);
  if (!Number.isFinite(startsAt) || Math.abs(startsAt - Date.now()) > 5 * YEAR_MS) {
    return { error: 'Pick a valid date and time.' };
  }
  return {
    value: {
      title,
      description,
      startsAt: Math.round(startsAt),
      location,
      link: location ? linkFrom(location) : null,
      rsvps: {}, // userId -> 'going' | 'maybe' | 'no'
    },
  };
}

module.exports = { RSVP, sanitizeContact, sanitizePoll, sanitizeEvent };
