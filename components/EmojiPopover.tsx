"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import dynamic from "next/dynamic";
import { Loader2, Smile, Star, X } from "lucide-react";
import type { Categories } from "emoji-picker-react";
import { useIsDark } from "@/lib/useIsDark";
import type { MySticker } from "@/lib/stickers";
import type { FavoriteStickerView } from "@/lib/favoriteStickers";

// Category ids as plain strings (type-only import above keeps the library out of the main bundle).
const cat = (id: string) => id as unknown as Categories;
const BASE_CATEGORIES = [
  { category: cat("smileys_people"), name: "Smileys & People" },
  { category: cat("animals_nature"), name: "Animals & Nature" },
  { category: cat("food_drink"), name: "Food & Drink" },
  { category: cat("travel_places"), name: "Travel & Places" },
  { category: cat("activities"), name: "Activities" },
  { category: cat("objects"), name: "Objects" },
  { category: cat("symbols"), name: "Symbols" },
  { category: cat("flags"), name: "Flags" },
];

const PICKER_W = 352;
const PICKER_H = 420;
const TABS_H = 40;

type Tab = "emoji" | "favorites";
// Reopening the drawer returns to the tab used last (like WhatsApp).
let lastTab: Tab = "emoji";
const GAP = 8;
const MARGIN = 8;

function Loading() {
  return (
    <div className="flex h-full w-full items-center justify-center text-muted">
      <Loader2 className="h-6 w-6 animate-spin" aria-label="Loading emoji picker" />
    </div>
  );
}

// The picker (and its emoji data) only downloads the first time someone opens it.
const EmojiPicker = dynamic(() => import("emoji-picker-react"), { ssr: false, loading: Loading });

type Props = {
  /** An element to follow (re-measured on resize/scroll), or a fixed rectangle. */
  anchor: HTMLElement | DOMRect;
  /** Horizontal alignment with the anchor. */
  align?: "start" | "end";
  /** Called with the native emoji (including the chosen skin tone). */
  onPick: (emoji: string) => void;
  onClose: () => void;
  /** Elements that shouldn't count as "outside" (e.g. the toggle button). */
  ignore?: React.RefObject<HTMLElement | null>;
  label: string;
  /** Adds a "My Stickers" tab; clicking one calls onSticker instead of onPick. */
  stickers?: MySticker[];
  onSticker?: (id: string) => void;
  /** Adds a "Favorites" (star) tab: stickers saved from chats. Clicking one sends it. */
  favorites?: FavoriteStickerView[];
  onFavorite?: (id: string) => void;
  onRemoveFavorite?: (id: string) => void;
};

/**
 * Full emoji picker (categories, search, skin tones, recently used) in a floating panel.
 * Rendered into <body> with fixed positioning so scrolling containers can't clip it.
 */
export default function EmojiPopover({
  anchor,
  align = "start",
  onPick,
  onClose,
  ignore,
  label,
  stickers,
  onSticker,
  favorites,
  onFavorite,
  onRemoveFavorite,
}: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const dark = useIsDark();
  const [pos, setPos] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  const [coarse] = useState(() => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches);

  // Keep the latest callbacks without re-binding listeners (the picker may hold on to the first onEmojiClick).
  const pickRef = useRef(onPick);
  const closeRef = useRef(onClose);
  const stickerRef = useRef(onSticker);
  useLayoutEffect(() => {
    pickRef.current = onPick;
    closeRef.current = onClose;
    stickerRef.current = onSticker;
  });

  const withStickers = Boolean(stickers && onSticker);
  const withFavorites = Boolean(favorites && onFavorite && onRemoveFavorite);
  const [tab, setTabState] = useState<Tab>(() => (withFavorites ? lastTab : "emoji"));
  const setTab = (t: Tab) => {
    lastTab = t;
    setTabState(t);
  };
  const categories = withStickers
    ? [
        { category: cat("suggested"), name: "Recently used" },
        { category: cat("custom"), name: "My Stickers" },
        ...BASE_CATEGORIES,
      ]
    : [{ category: cat("suggested"), name: "Recently used" }, ...BASE_CATEGORIES];
  const customEmojis = withStickers ? stickers!.map((s) => ({ id: s.id, names: ["sticker", "my sticker"], imgUrl: s.url })) : [];

  const place = useCallback(() => {
    const rect = anchor instanceof HTMLElement ? anchor.getBoundingClientRect() : anchor;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(PICKER_W, vw - MARGIN * 2);
    const height = Math.min(PICKER_H, vh - MARGIN * 2);
    // Prefer above the anchor; flip below if there's no room; clamp into the viewport either way.
    let top = rect.top - height - GAP;
    if (top < MARGIN) top = rect.bottom + GAP;
    top = Math.min(Math.max(MARGIN, top), vh - height - MARGIN);
    let left = align === "end" ? rect.right - width : rect.left;
    left = Math.min(Math.max(MARGIN, left), vw - width - MARGIN);
    setPos({ top, left, width, height });
  }, [anchor, align]);

  useLayoutEffect(() => {
    place();
    window.addEventListener("resize", place);
    if (anchor instanceof HTMLElement) window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [place, anchor]);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (panel.current?.contains(target) || ignore?.current?.contains(target)) return;
      if (anchor instanceof HTMLElement && anchor.contains(target)) return;
      closeRef.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closeRef.current();
      }
    };
    document.addEventListener("pointerdown", onDown);
    // window capture runs before document listeners, so Esc closes only the picker, not a dialog under it.
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [anchor, ignore]);

  if (!pos) return null;

  return createPortal(
    <div
      ref={panel}
      data-msg-ui
      role="dialog"
      aria-label={label}
      className="fixed z-[60] flex flex-col overflow-hidden rounded-xl border border-line bg-popover shadow-2xl animate-pop-in"
      style={{ top: pos.top, left: pos.left, width: pos.width, height: pos.height }}
    >
      {withFavorites && (
        <div
          role="tablist"
          aria-label="Emoji and stickers"
          className="flex shrink-0 border-b border-line"
          style={{ height: TABS_H }}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              const next = tab === "emoji" ? "favorites" : "emoji";
              setTab(next);
              (e.currentTarget.querySelector(`[data-tab="${next}"]`) as HTMLElement | null)?.focus();
            }
          }}
        >
          <TabButton id="emoji" active={tab === "emoji"} onSelect={setTab} icon={<Smile className="h-4 w-4" />} label="Emoji" />
          <TabButton
            id="favorites"
            active={tab === "favorites"}
            onSelect={setTab}
            icon={<Star className={`h-4 w-4 ${tab === "favorites" ? "fill-current" : ""}`} />}
            label="Favorites"
            count={favorites!.length}
          />
        </div>
      )}
      {tab === "favorites" && withFavorites && (
        <FavoritesPanel favorites={favorites!} coarse={coarse} onSend={(id) => onFavorite!(id)} onRemove={(id) => onRemoveFavorite!(id)} />
      )}
      {/* Kept mounted while on Favorites so search text and scroll position survive switching tabs. */}
      <div className={tab === "emoji" ? "min-h-0 flex-1" : "hidden"}>
      <EmojiPicker
        onEmojiClick={(data) => {
          if (data.isCustom) stickerRef.current?.(data.emoji); // custom entries are our saved stickers (emoji = id)
          else pickRef.current(data.emoji);
        }}
        categories={categories}
        customEmojis={customEmojis}
        // Native emoji: no images fetched from a CDN, and they match what the chat renders.
        emojiStyle="native"
        theme={dark ? "dark" : "light"}
        suggestedEmojisMode="recent"
        lazyLoadEmojis
        autoFocusSearch={!coarse}
        searchPlaceholder="Search emoji"
        previewConfig={{ showPreview: false }}
        width={pos.width}
        height={pos.height - (withFavorites ? TABS_H : 0)}
        style={{ border: "none", borderRadius: 0, background: "transparent" }}
      />
      </div>
    </div>,
    document.body,
  );
}

function TabButton({
  id,
  active,
  onSelect,
  icon,
  label,
  count,
}: {
  id: Tab;
  active: boolean;
  onSelect: (t: Tab) => void;
  icon: React.ReactNode;
  label: string;
  count?: number;
}) {
  return (
    <button
      type="button"
      role="tab"
      data-tab={id}
      aria-selected={active}
      tabIndex={active ? 0 : -1}
      onClick={() => onSelect(id)}
      className={`relative flex flex-1 items-center justify-center gap-1.5 text-sm font-medium transition ${
        active ? "text-mint-dark dark:text-mint" : "text-muted hover:text-fg"
      }`}
    >
      {icon}
      {label}
      {count ? <span className="rounded-full bg-surface-3 px-1.5 text-[11px] text-muted tabular-nums">{count}</span> : null}
      {active && <span className="absolute inset-x-6 bottom-0 h-0.5 rounded-full bg-current" aria-hidden />}
    </button>
  );
}

function FavoritesPanel({
  favorites,
  coarse,
  onSend,
  onRemove,
}: {
  favorites: FavoriteStickerView[];
  coarse: boolean;
  onSend: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  if (favorites.length === 0) {
    return (
      <div role="tabpanel" aria-label="Favorites" className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-8 text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-amber-400/15 text-amber-500">
          <Star className="h-6 w-6 fill-current" />
        </span>
        <p className="text-sm font-medium text-fg">No favorite stickers yet</p>
        <p className="text-[13px] text-muted">
          {coarse ? "Tap" : "Hover over"} any sticker in a chat and choose “Add to Favorites”. They’ll be here to send in any room.
        </p>
      </div>
    );
  }
  return (
    <div role="tabpanel" aria-label="Favorites" className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-3">
      <ul className="grid grid-cols-4 gap-2">
        {favorites.map((f) => (
          <li key={f.id} className="group/fav relative">
            <button
              type="button"
              onClick={() => onSend(f.id)}
              aria-label="Send this sticker"
              title="Send"
              className="flex aspect-square w-full items-center justify-center rounded-lg p-1 transition hover:bg-surface-3 focus-visible:bg-surface-3"
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- local object URL */}
              <img src={f.url} alt="" className="h-full w-full object-contain" draggable={false} />
            </button>
            <button
              type="button"
              onClick={() => onRemove(f.id)}
              aria-label="Remove from Favorites"
              title="Remove from Favorites"
              className={`absolute -top-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full border border-line bg-popover text-muted shadow-sm transition hover:text-rose-500 focus-visible:opacity-100 ${
                coarse ? "opacity-100" : "opacity-0 group-hover/fav:opacity-100"
              }`}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
