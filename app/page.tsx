"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Check,
  Copy,
  Hourglass,
  Infinity as InfinityIcon,
  Link2,
  Loader2,
  LogIn,
  MessageCircle,
  Plus,
  ShieldCheck,
  Timer,
  Users,
  Zap,
} from "lucide-react";
import type { Lifetime } from "@/lib/types";
import { LIFETIME_OPTIONS } from "@/lib/lifetimeOptions";
import { sortRooms, useJoinedRooms } from "@/lib/joinedRooms";
import ProfileEditor from "@/components/ProfileEditor";
import ThemeToggle from "@/components/ThemeToggle";
import { COLORS, EMOJIS, loadProfile, randomPick, saveProfile, toProfile, type SavedProfile } from "@/lib/profile";
import { request } from "@/lib/socket";
import { copyText, inviteLink } from "@/lib/clipboard";

const CODE_CHARS = /[^ABCDEFGHJKLMNPQRSTUVWXYZ23456789]/g;

export default function Landing() {
  const router = useRouter();
  const [profile, setProfile] = useState<SavedProfile>({ name: "", emoji: EMOJIS[0], color: COLORS[0] });
  const [joinCode, setJoinCode] = useState("");
  const [busy, setBusy] = useState<"create" | "join" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [createdCode, setCreatedCode] = useState<string | null>(null);
  const [lifetime, setLifetime] = useState<Lifetime>("24h");
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  // Rooms this browser is already in: offer a way straight back to them.
  const joinedRooms = useJoinedRooms();
  const recent = sortRooms(joinedRooms).find((r) => !r.gone);

  // Restore the saved profile (or roll a random avatar) after hydration.
  useEffect(() => {
    setProfile(loadProfile() ?? { name: "", emoji: randomPick(EMOJIS), color: randomPick(COLORS) });
  }, []);

  const nameOk = profile.name.trim().length > 0;

  function requireName() {
    if (nameOk) return true;
    setError("Pick a display name first.");
    document.getElementById("display-name")?.focus();
    return false;
  }

  async function handleCreate() {
    setError(null);
    if (!requireName()) return;
    setBusy("create");
    try {
      saveProfile(profile);
      const res = await request<{ code: string }>("room:create", { profile: toProfile(profile), lifetime });
      if (!res.ok) throw new Error(res.error);
      setCreatedCode(res.code);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!requireName()) return;
    if (joinCode.length !== 6) {
      setError("Room codes are 6 characters.");
      return;
    }
    setBusy("join");
    try {
      const res = await fetch(`/api/rooms/${joinCode}`);
      const data = await res.json().catch(() => ({}));
      if (!data.exists) throw new Error("No room with that code. Double-check it with the host.");
      if (data.locked) throw new Error("That room is locked by the host.");
      saveProfile(profile);
      router.push(`/room/${joinCode}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  }

  async function copy(kind: "code" | "link") {
    if (!createdCode) return;
    const ok = await copyText(kind === "code" ? createdCode : inviteLink(createdCode));
    if (ok) {
      setCopied(kind);
      setTimeout(() => setCopied(null), 1600);
    }
  }

  return (
    <main className="landing-bg relative min-h-dvh text-white">
      <ThemeToggle className="absolute top-4 right-4 text-white/70 hover:bg-white/10 hover:text-white" />
      <div className="mx-auto grid min-h-dvh max-w-6xl items-center gap-10 px-5 py-10 lg:grid-cols-[1.05fr_1fr] lg:gap-16">
        {/* Pitch */}
        <section className="max-w-xl">
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-sm text-white/70">
            <MessageCircle className="h-4 w-4 text-mint" /> RoomChat
          </div>
          <h1 className="text-4xl leading-[1.05] font-bold tracking-tight sm:text-6xl">
            One code.
            <br />
            <span className="text-mint">Everyone&apos;s in.</span>
          </h1>
          <p className="mt-5 text-lg text-white/65">
            Spin up a private chat room in a second, share the 6-character code, and talk in real time. No sign-up, no
            history kept after the room closes.
          </p>
          <ul className="mt-8 hidden gap-4 text-sm text-white/70 sm:grid sm:grid-cols-3">
            <li className="flex items-center gap-2">
              <Zap className="h-4 w-4 text-mint" /> Instant delivery
            </li>
            <li className="flex items-center gap-2">
              <Users className="h-4 w-4 text-mint" /> Live participant list
            </li>
            <li className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-mint" /> Host can lock &amp; kick
            </li>
          </ul>
        </section>

        {/* Card */}
        <section className="w-full rounded-3xl bg-surface p-6 text-fg shadow-2xl shadow-black/40 sm:p-8">
          {createdCode ? (
            <div className="animate-pop-in">
              <div className="mb-1 inline-flex items-center gap-1.5 rounded-full bg-mint/15 px-2.5 py-1 text-xs font-semibold text-mint-dark">
                <Check className="h-3.5 w-3.5" /> Room created
              </div>
              <h2 className="mt-2 text-2xl font-bold">Share this code</h2>
              <p className="mt-1 text-sm text-muted">Anyone with the code or link can join until you lock the room.</p>
              <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-surface-2 px-2.5 py-1 text-xs font-medium text-muted">
                {lifetime === "persistent" ? (
                  <>
                    <InfinityIcon className="h-3.5 w-3.5" /> No timer: the room lasts until everyone leaves
                  </>
                ) : (
                  <>
                    <Timer className="h-3.5 w-3.5" /> Self-destructs in {lifetime === "1h" ? "1 hour" : "24 hours"}, with
                    everything in it
                  </>
                )}
              </p>

              <div className="my-6 flex justify-between gap-1.5 sm:gap-2" aria-label={`Room code ${createdCode}`}>
                {createdCode.split("").map((ch, i) => (
                  <span
                    key={i}
                    className="flex h-14 flex-1 items-center justify-center rounded-xl bg-pine font-mono text-2xl font-bold text-white sm:h-16 sm:text-3xl"
                  >
                    {ch}
                  </span>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => copy("code")}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-line px-4 py-2.5 text-sm font-semibold transition hover:bg-surface-2"
                >
                  {copied === "code" ? <Check className="h-4 w-4 text-mint-dark" /> : <Copy className="h-4 w-4" />}
                  {copied === "code" ? "Copied" : "Copy code"}
                </button>
                <button
                  onClick={() => copy("link")}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-line px-4 py-2.5 text-sm font-semibold transition hover:bg-surface-2"
                >
                  {copied === "link" ? <Check className="h-4 w-4 text-mint-dark" /> : <Link2 className="h-4 w-4" />}
                  {copied === "link" ? "Copied" : "Copy invite link"}
                </button>
              </div>

              <button
                onClick={() => router.push(`/room/${createdCode}`)}
                className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-mint px-4 py-3 font-semibold text-ink transition hover:bg-mint-dark hover:text-white"
              >
                Enter room <ArrowRight className="h-4 w-4" />
              </button>
              <button
                onClick={() => setCreatedCode(null)}
                className="mt-2 w-full py-2 text-sm text-muted hover:text-fg"
              >
                Back
              </button>
            </div>
          ) : (
            <>
              {recent && loadProfile() && (
                <button
                  type="button"
                  onClick={() => router.push(`/room/${recent.code}`)}
                  className="mb-6 flex w-full items-center gap-3 rounded-2xl border border-mint/40 bg-mint/10 p-3 text-left transition hover:bg-mint/15"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-mint text-ink">
                    <MessageCircle className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">Open your chats</span>
                    <span className="block text-xs text-muted">
                      {joinedRooms.filter((r) => !r.gone).length} room{joinedRooms.filter((r) => !r.gone).length === 1 ? "" : "s"}, newest{" "}
                      <span className="font-mono">{recent.code}</span>
                    </span>
                  </span>
                  <ArrowRight className="h-4 w-4 text-muted" />
                </button>
              )}
              <h2 className="mb-5 text-xl font-bold">Set up your profile</h2>
              <ProfileEditor value={profile} onChange={setProfile} />

              <fieldset className="mt-6">
                <legend className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">
                  New room self-destructs after
                </legend>
                <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-surface-2 p-1" role="radiogroup">
                  {LIFETIME_OPTIONS.map(({ value, label, hint, icon: Icon }) => (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={lifetime === value}
                      title={hint}
                      onClick={() => setLifetime(value)}
                      className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-sm font-medium transition ${
                        lifetime === value ? "bg-surface text-fg shadow-sm ring-1 ring-line" : "text-muted hover:text-fg"
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      {label}
                    </button>
                  ))}
                </div>
                <p className="mt-1.5 text-xs text-muted">
                  {LIFETIME_OPTIONS.find((o) => o.value === lifetime)?.hint}. Only applies when you create a room.
                </p>
              </fieldset>

              <div className="mt-7 space-y-3">
                <button
                  onClick={handleCreate}
                  disabled={busy !== null}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-mint px-4 py-3 font-semibold text-ink transition hover:bg-mint-dark hover:text-white disabled:opacity-60"
                >
                  {busy === "create" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                  Create Room
                </button>

                <div className="flex items-center gap-3 text-xs font-medium text-muted uppercase">
                  <span className="h-px flex-1 bg-line" /> or join one <span className="h-px flex-1 bg-line" />
                </div>

                <form onSubmit={handleJoin} className="flex gap-2">
                  <input
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(CODE_CHARS, "").slice(0, 6))}
                    placeholder="ROOM CODE"
                    aria-label="Room code"
                    autoCapitalize="characters"
                    autoComplete="off"
                    spellCheck={false}
                    className="min-w-0 flex-1 rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 text-center font-mono text-lg font-semibold tracking-[0.3em] uppercase outline-none transition placeholder:tracking-widest placeholder:text-muted/50 focus:border-pine focus:bg-surface focus:ring-4 focus:ring-pine/10 dark:focus:border-mint"
                  />
                  <button
                    type="submit"
                    disabled={busy !== null}
                    className="inline-flex items-center gap-2 rounded-xl bg-pine px-5 font-semibold text-white transition hover:bg-pine-light disabled:opacity-60"
                  >
                    {busy === "join" ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
                    Join
                  </button>
                </form>
              </div>
            </>
          )}

          {error && (
            <p role="alert" className="mt-4 rounded-lg bg-rose-50 dark:bg-rose-500/10 dark:text-rose-300 px-3 py-2 text-sm text-rose-700">
              {error}
            </p>
          )}
        </section>
      </div>
    </main>
  );
}
