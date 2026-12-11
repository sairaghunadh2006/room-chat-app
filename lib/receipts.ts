import type { Participant, UserMessage } from "./types";

export type ReceiptState = "sent" | "delivered" | "seen";
export type Receipt = { state: ReceiptState; seenBy: string[] };

/**
 * WhatsApp group semantics: a message is Delivered once everyone who was in the room when it was
 * sent has received it, and Seen once all of them have viewed the room since. People who joined
 * later don't count (otherwise a newcomer could turn a blue tick grey again).
 */
export function receiptFor(m: UserMessage, participants: Participant[], selfId: string): Receipt {
  const recipients = participants.filter((p) => p.id !== selfId && p.joinedAt <= m.ts);
  const seenBy = recipients.filter((p) => p.lastSeen >= m.seq).map((p) => p.name);
  if (recipients.length === 0) return { state: "sent", seenBy };
  if (seenBy.length === recipients.length) return { state: "seen", seenBy };
  const delivered = recipients.every((p) => p.lastDelivered >= m.seq);
  return { state: delivered ? "delivered" : "sent", seenBy };
}
