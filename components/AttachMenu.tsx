"use client";

import { useEffect, useRef } from "react";
import { BarChart3, Camera, CalendarDays, FileText, Headphones, Image as ImageIcon, Sticker, UserRound } from "lucide-react";
import { OptionIcon } from "./Modal";

export type AttachOption = "document" | "media" | "camera" | "audio" | "contact" | "poll" | "event" | "sticker";

export const ATTACH_OPTIONS: { id: AttachOption; label: string; color: string; Icon: typeof FileText }[] = [
  { id: "document", label: "Document", color: "#7f66ff", Icon: FileText },
  { id: "media", label: "Photos & videos", color: "#007bfc", Icon: ImageIcon },
  { id: "camera", label: "Camera", color: "#ff2e74", Icon: Camera },
  { id: "audio", label: "Audio", color: "#fa6533", Icon: Headphones },
  { id: "contact", label: "Contact", color: "#009de2", Icon: UserRound },
  { id: "poll", label: "Poll", color: "#ffbc38", Icon: BarChart3 },
  { id: "event", label: "Event", color: "#f0466a", Icon: CalendarDays },
  { id: "sticker", label: "New sticker", color: "#02a698", Icon: Sticker },
];

type Props = {
  onSelect: (option: AttachOption) => void;
  onClose: () => void;
  /** The paperclip button (clicks on it toggle instead of counting as "outside"). */
  toggle: React.RefObject<HTMLElement | null>;
};

/** WhatsApp-style attachment menu, opening above the paperclip. Arrow keys move between options. */
export default function AttachMenu({ onSelect, onClose, toggle }: Props) {
  const menu = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    menu.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !toggle.current?.contains(t)) closeRef.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closeRef.current();
        toggle.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [toggle]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [...(menu.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
  }

  return (
    <div
      ref={menu}
      role="menu"
      aria-label="Attach"
      onKeyDown={onKeyDown}
      className="absolute bottom-full left-2 z-40 mb-2 w-60 origin-bottom-left animate-pop-in rounded-2xl border border-line bg-popover p-1.5 shadow-2xl"
    >
      {ATTACH_OPTIONS.map(({ id, label, color, Icon }) => (
        <button
          key={id}
          type="button"
          role="menuitem"
          onClick={() => onSelect(id)}
          className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left text-[15px] text-fg transition outline-none hover:bg-surface-3 focus-visible:bg-surface-3"
        >
          <OptionIcon color={color} size="sm">
            <Icon className="h-4 w-4" />
          </OptionIcon>
          {label}
        </button>
      ))}
    </div>
  );
}
