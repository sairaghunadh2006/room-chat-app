"use client";

import { useEffect, useState } from "react";

/** Milliseconds left until `expiresAt` (ticking every second), or null when there's no deadline. */
export function useCountdown(expiresAt: number | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!expiresAt) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [expiresAt]);
  return expiresAt ? Math.max(0, expiresAt - now) : null;
}

/** "23h 59m", "12m 05s", "42s" */
export function formatRemaining(ms: number) {
  const total = Math.ceil(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, "0")}s`;
  return `${s}s`;
}

export const LIFETIME_LABELS = {
  "1h": "1 hour",
  "24h": "24 hours",
  persistent: "Persistent",
} as const;
