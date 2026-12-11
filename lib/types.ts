export type Profile = {
  id: string;
  name: string;
  emoji: string;
  color: string;
};

export type Participant = Omit<Profile, "id"> & {
  id: string;
  joinedAt: number;
  online: boolean;
  /** Read-receipt watermarks: highest message seq delivered to / seen by this person. */
  lastDelivered: number;
  lastSeen: number;
};

export type RoomState = {
  code: string;
  hostId: string;
  locked: boolean;
  createdAt: number;
  lifetime: Lifetime;
  /** null = persistent */
  expiresAt: number | null;
  participants: Participant[];
};

export type SystemMessage = {
  id: string;
  seq: number;
  type: "system";
  text: string;
  ts: number;
};

export type Lifetime = "1h" | "24h" | "persistent";

export type MediaKind = "image" | "video" | "audio" | "file" | "sticker";

export type MediaInfo = {
  id: string;
  kind: MediaKind;
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
  /** seconds (audio/video) */
  duration: number | null;
  /** 0-100 levels for voice notes */
  waveform: number[] | null;
  viewOnce: boolean;
  /** userIds who opened a view-once photo */
  openedBy: string[];
  /** view-once photo erased from the server */
  expired: boolean;
  /** Original file name (documents, audio files); null for voice notes/photos. */
  name: string | null;
  /** Audio recorded in-app (voice note) vs. an uploaded audio file. */
  voice: boolean;
  /** Client-only: object URL of the local file while/after uploading. */
  localUrl?: string;
  /** Client-only: upload progress 0..1 */
  progress?: number;
};

export type ContactCard = { name: string; handle: string };

export type PollOption = { id: string; text: string; votes: string[] };
export type Poll = { question: string; options: PollOption[]; multiple: boolean };

export type Rsvp = "going" | "maybe" | "no";
export type ChatEvent = {
  title: string;
  description: string;
  startsAt: number;
  location: string;
  /** Set only for http(s) locations. */
  link: string | null;
  rsvps: Record<string, Rsvp>;
};

export type ReplySnapshot = {
  id: string;
  userId: string;
  name: string;
  color: string;
  text: string;
};

export type UserMessage = {
  id: string;
  /** 0 for local messages the server hasn't accepted yet. */
  seq: number;
  clientId: string | null;
  type: "user";
  userId: string;
  name: string;
  emoji: string;
  color: string;
  text: string;
  ts: number;
  replyTo: ReplySnapshot | null;
  /** userId -> emoji (one reaction per person). */
  reactions: Record<string, string>;
  editedAt: number | null;
  deleted: boolean;
  media: MediaInfo | null;
  contact: ContactCard | null;
  poll: Poll | null;
  event: ChatEvent | null;
  /** Client-only: set while waiting for the server, or when sending failed. */
  status?: "pending" | "failed";
};

export type ChatMessage = SystemMessage | UserMessage;

export type ReceiptUpdate = { code?: string; userId: string; lastDelivered: number; lastSeen: number };
export type TypingEvent = { code?: string; userId: string; typing: boolean };

/** Room events carry the room they belong to (one connection is in many rooms). */
export type RoomEvent<T> = T & { code?: string };

/** One room in the chat list, as the server reports it for this person. */
export type RoomSummary = {
  code: string;
  hostId: string;
  locked: boolean;
  lifetime: Lifetime;
  expiresAt: number | null;
  members: number;
  online: number;
  lastActivity: number;
  unread: number;
  last: {
    id: string;
    seq: number;
    ts: number;
    type: "user" | "system";
    userId: string | null;
    name: string | null;
    text: string;
    deleted: boolean;
  } | null;
};

export type Ack<T = object> = ({ ok: true } & T) | { ok: false; error: string };
