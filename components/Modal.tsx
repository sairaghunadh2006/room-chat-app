"use client";

import { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";

type Props = {
  title: string;
  icon?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
};

/** Shared dialog shell: Esc / backdrop closes, focus moves inside, scrolls on small screens. */
export default function Modal({ title, icon, onClose, children, footer, wide }: Props) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closeRef.current();
      }
    };
    document.addEventListener("keydown", onKey, true);
    // Focus the first field (or the panel) when opening.
    const first = panel.current?.querySelector<HTMLElement>("input, textarea, select, button:not([data-close])");
    (first ?? panel.current)?.focus();
    return () => document.removeEventListener("keydown", onKey, true);
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-5"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-surface text-fg shadow-2xl outline-none animate-pop-in sm:rounded-2xl ${
          wide ? "sm:max-w-lg" : "sm:max-w-md"
        }`}
      >
        <div className="flex shrink-0 items-center gap-3 border-b border-line px-5 py-3.5">
          {icon}
          <h2 id={titleId} className="flex-1 text-base font-semibold">
            {title}
          </h2>
          <button
            type="button"
            data-close
            onClick={onClose}
            className="rounded-full p-1.5 text-muted hover:bg-surface-2 hover:text-fg"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex shrink-0 justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export const fieldClass =
  "w-full rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 text-[15px] text-fg outline-none transition placeholder:text-muted focus:border-mint focus:bg-surface focus:ring-4 focus:ring-mint/15";
export const labelClass = "mb-1.5 block text-xs font-semibold tracking-wide text-muted uppercase";
export const primaryButton =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-mint-dark px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-pine disabled:cursor-not-allowed disabled:opacity-50";
export const secondaryButton =
  "inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-muted transition hover:bg-surface-2 hover:text-fg";

/** Colored round icon used by the attachment menu and modal headers. */
export function OptionIcon({ color, children, size = "md" }: { color: string; children: React.ReactNode; size?: "sm" | "md" }) {
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-full text-white ${size === "sm" ? "h-8 w-8" : "h-10 w-10"}`}
      style={{ backgroundColor: color }}
    >
      {children}
    </span>
  );
}
