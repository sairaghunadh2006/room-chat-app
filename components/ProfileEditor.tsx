"use client";

import { Check, Shuffle } from "lucide-react";
import Avatar from "./Avatar";
import { COLORS, EMOJIS, randomPick, type SavedProfile } from "@/lib/profile";

type Props = {
  value: SavedProfile;
  onChange: (p: SavedProfile) => void;
  autoFocus?: boolean;
};

export const MAX_NAME = 24;

export default function ProfileEditor({ value, onChange, autoFocus }: Props) {
  const set = (patch: Partial<SavedProfile>) => onChange({ ...value, ...patch });

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-4">
        <Avatar emoji={value.emoji} color={value.color} size="lg" />
        <div className="min-w-0 flex-1">
          <label htmlFor="display-name" className="mb-1.5 block text-xs font-semibold tracking-wide text-muted uppercase">
            Display name
          </label>
          <input
            id="display-name"
            value={value.name}
            onChange={(e) => set({ name: e.target.value.slice(0, MAX_NAME) })}
            placeholder="e.g. Sam"
            autoFocus={autoFocus}
            autoComplete="nickname"
            maxLength={MAX_NAME}
            className="w-full rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 text-base text-fg outline-none transition focus:border-mint focus:bg-surface focus:ring-4 focus:ring-mint/15"
          />
        </div>
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs font-semibold tracking-wide text-muted uppercase">Avatar</span>
          <button
            type="button"
            onClick={() => set({ emoji: randomPick(EMOJIS), color: randomPick(COLORS) })}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-muted transition hover:bg-surface-3 hover:text-fg"
          >
            <Shuffle className="h-3.5 w-3.5" /> Surprise me
          </button>
        </div>
        <div className="grid grid-cols-9 gap-1.5" role="radiogroup" aria-label="Avatar emoji">
          {EMOJIS.map((e) => (
            <button
              key={e}
              type="button"
              role="radio"
              aria-checked={value.emoji === e}
              aria-label={`Emoji ${e}`}
              onClick={() => set({ emoji: e })}
              className={`flex aspect-square items-center justify-center rounded-lg text-xl transition ${
                value.emoji === e ? "bg-pine ring-2 ring-mint" : "bg-surface-2 hover:bg-surface-3"
              }`}
            >
              {e}
            </button>
          ))}
        </div>
      </div>

      <div>
        <span className="mb-2 block text-xs font-semibold tracking-wide text-muted uppercase">Color</span>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Avatar color">
          {COLORS.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={value.color === c}
              aria-label={`Color ${c}`}
              onClick={() => set({ color: c })}
              className={`flex h-8 w-8 items-center justify-center rounded-full transition hover:scale-110 ${
                value.color === c ? "ring-2 ring-fg ring-offset-2 ring-offset-surface" : ""
              }`}
              style={{ backgroundColor: c }}
            >
              {value.color === c && <Check className="h-4 w-4 text-white" strokeWidth={3} />}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
