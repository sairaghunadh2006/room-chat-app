import { Hourglass, Infinity as InfinityIcon, Timer } from "lucide-react";
import type { Lifetime } from "./types";

/** Self-destruct choices when creating a room (landing page and the chat list's "Create room"). */
export const LIFETIME_OPTIONS: { value: Lifetime; label: string; hint: string; icon: typeof Timer }[] = [
  { value: "1h", label: "1 hour", hint: "Erased after 1 hour", icon: Timer },
  { value: "24h", label: "24 hours", hint: "Erased after 24 hours", icon: Hourglass },
  { value: "persistent", label: "No timer", hint: "Lasts until everyone leaves", icon: InfinityIcon },
];
