"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Loader2, LogIn } from "lucide-react";
import ProfileEditor from "@/components/ProfileEditor";
import RoomsProvider from "@/components/RoomsProvider";
import RoomSwitcher from "@/components/RoomSwitcher";
import { COLORS, EMOJIS, getUserId, loadProfile, randomPick, saveProfile, type SavedProfile } from "@/lib/profile";

/**
 * Shared by every /room/<code> page, and kept mounted while switching between them: the chat list on
 * the left and the connection to every joined room stay put; only the chat view on the right changes.
 */
export default function RoomLayout({ children }: { children: React.ReactNode }) {
  const params = useParams<{ code?: string }>();
  const code = (params.code ?? "").toUpperCase() || null;

  // null = not read from storage yet (avoids a hydration mismatch).
  const [profile, setProfile] = useState<SavedProfile | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const saved = loadProfile();
    if (saved?.name.trim()) setProfile(saved);
    setReady(true);
  }, []);
  const selfId = useMemo(() => (ready ? getUserId() : ""), [ready]);

  if (!ready) {
    return (
      <main className="landing-bg flex min-h-dvh items-center justify-center text-white">
        <Loader2 className="h-6 w-6 animate-spin" />
      </main>
    );
  }

  // Arrived via an invite link without a profile: set one up first.
  if (!profile) return <ProfileGate code={code} onDone={setProfile} />;

  return (
    <RoomsProvider profile={profile} selfId={selfId} activeCode={code}>
      <div className="flex h-dvh overflow-hidden bg-wall">
        <RoomSwitcher profile={profile} />
        <div className="flex min-w-0 flex-1">{children}</div>
      </div>
    </RoomsProvider>
  );
}

function ProfileGate({ code, onDone }: { code: string | null; onDone: (p: SavedProfile) => void }) {
  const router = useRouter();
  const [draft, setDraft] = useState<SavedProfile>(() => ({ name: "", emoji: randomPick(EMOJIS), color: randomPick(COLORS) }));
  const [error, setError] = useState<string | null>(null);
  return (
    <main className="landing-bg flex min-h-dvh items-center justify-center p-5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!draft.name.trim()) {
            setError("Pick a display name first.");
            return;
          }
          saveProfile(draft);
          onDone(draft);
        }}
        className="w-full max-w-md rounded-3xl bg-surface p-6 shadow-2xl sm:p-8 animate-pop-in"
      >
        <p className="text-sm text-muted">You&apos;ve been invited to room</p>
        <h1 className="mb-6 font-mono text-3xl font-bold tracking-[0.2em] text-pine dark:text-mint">{code}</h1>
        <ProfileEditor value={draft} onChange={setDraft} autoFocus />
        {error && (
          <p role="alert" className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
            {error}
          </p>
        )}
        <button
          type="submit"
          className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-mint px-4 py-3 font-semibold text-ink transition hover:bg-mint-dark hover:text-white"
        >
          <LogIn className="h-4 w-4" /> Join room
        </button>
        <button type="button" onClick={() => router.push("/")} className="mt-2 w-full py-2 text-sm text-muted hover:text-fg">
          Cancel
        </button>
      </form>
    </main>
  );
}
