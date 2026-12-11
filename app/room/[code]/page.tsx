"use client";

import { useParams } from "next/navigation";
import ChatRoom from "@/components/ChatRoom";
import { useRooms } from "@/components/RoomsProvider";

/** The open chat. The layout around it (chat list, connections to the other rooms) stays mounted. */
export default function RoomPage() {
  const params = useParams<{ code: string }>();
  const code = (params.code ?? "").toUpperCase();
  const { profile } = useRooms();
  // A fresh chat view per room: its own messages, draft and scroll position.
  return <ChatRoom key={code} code={code} profile={profile} />;
}
