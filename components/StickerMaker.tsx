"use client";

import { useEffect, useRef, useState } from "react";
import { ImagePlus, Smile, Sticker, Trash2, Type } from "lucide-react";
import Modal, { OptionIcon, fieldClass, labelClass, primaryButton, secondaryButton } from "./Modal";
import EmojiPopover from "./EmojiPopover";
import { MEDIA_LIMITS } from "@/lib/media";
import { MAX_STICKERS, removeSticker, useMyStickers } from "@/lib/stickers";

const SIZE = 512;
const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
const TEXT_COLORS = ["#111b21", "#ffffff", "#25d366", "#0ea5e9", "#f43f5e", "#f59e0b", "#a855f7"];
const BADGES = [
  { id: "none", label: "None", color: null },
  { id: "white", label: "White", color: "#ffffff" },
  { id: "mint", label: "Mint", color: "#25d366" },
  { id: "sky", label: "Sky", color: "#0ea5e9" },
  { id: "rose", label: "Rose", color: "#f43f5e" },
  { id: "ink", label: "Ink", color: "#111b21" },
] as const;

type Mode = "image" | "emoji";
type Fit = "contain" | "cover";
type Shape = "original" | "rounded" | "circle";

type Props = {
  onClose: () => void;
  /** Send a sticker image; `save` also adds it to My Stickers. */
  onSend: (blob: Blob, save: boolean) => void;
  /** Send one of the saved stickers. */
  onSendSaved: (id: string) => void;
  onNotice: (text: string) => void;
};

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.closePath();
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
}

export default function StickerMaker({ onClose, onSend, onSendSaved, onNotice }: Props) {
  const [mode, setMode] = useState<Mode>("image");
  const [file, setFile] = useState<File | null>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [fit, setFit] = useState<Fit>("contain");
  const [shape, setShape] = useState<Shape>("original");
  const [emoji, setEmoji] = useState("😎");
  const [text, setText] = useState("");
  const [textColor, setTextColor] = useState(TEXT_COLORS[0]);
  const [badge, setBadge] = useState<(typeof BADGES)[number]["id"]>("none");
  const [save, setSave] = useState(true);
  const [busy, setBusy] = useState(false);
  const [emojiAnchor, setEmojiAnchor] = useState<HTMLElement | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const saved = useMyStickers();

  // Load the chosen image.
  useEffect(() => {
    if (!file) return setImage(null);
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => setImage(img);
    img.onerror = () => onNotice("Couldn't read that image.");
    img.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file, onNotice]);

  // Draw the sticker.
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, SIZE, SIZE);
    ctx.save();

    if (mode === "image") {
      if (!image) return void ctx.restore();
      if (shape !== "original") {
        if (shape === "circle") {
          ctx.beginPath();
          ctx.arc(SIZE / 2, SIZE / 2, SIZE / 2 - 4, 0, Math.PI * 2);
        } else roundedRect(ctx, 4, 4, SIZE - 8, SIZE - 8, 72);
        ctx.clip();
      }
      const scale =
        fit === "cover" || shape === "circle"
          ? Math.max(SIZE / image.width, SIZE / image.height)
          : Math.min(SIZE / image.width, SIZE / image.height);
      const w = image.width * scale;
      const h = image.height * scale;
      ctx.drawImage(image, (SIZE - w) / 2, (SIZE - h) / 2, w, h);
    } else {
      const bg = BADGES.find((b) => b.id === badge)?.color;
      if (bg) {
        ctx.fillStyle = bg;
        ctx.shadowColor = "rgba(0,0,0,0.25)";
        ctx.shadowBlur = 18;
        roundedRect(ctx, 24, 24, SIZE - 48, SIZE - 48, 110);
        ctx.fill();
        ctx.shadowBlur = 0;
      }
      const hasText = text.trim().length > 0;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `${hasText ? 250 : 330}px ${EMOJI_FONT}`;
      ctx.fillText(emoji, SIZE / 2, hasText ? 205 : SIZE / 2 + 12);
      if (hasText) {
        let fontSize = 78;
        ctx.font = `800 ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
        while (ctx.measureText(text).width > SIZE - 70 && fontSize > 30) {
          fontSize -= 4;
          ctx.font = `800 ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
        }
        // Classic sticker lettering: thick outline, then the fill.
        ctx.lineJoin = "round";
        ctx.lineWidth = Math.round(fontSize / 4.5);
        ctx.strokeStyle = textColor === "#ffffff" ? "#111b21" : "#ffffff";
        ctx.strokeText(text, SIZE / 2, 410);
        ctx.fillStyle = textColor;
        ctx.fillText(text, SIZE / 2, 410);
      }
    }
    ctx.restore();
  }, [mode, image, fit, shape, emoji, text, textColor, badge]);

  const ready = mode === "emoji" || !!image;

  async function send() {
    const c = canvas.current;
    if (!c || !ready) return;
    setBusy(true);
    try {
      let blob: Blob | null;
      // Keep animated GIFs animated when they aren't reshaped.
      if (mode === "image" && file?.type === "image/gif" && shape === "original" && fit === "contain" && file.size <= MEDIA_LIMITS.sticker) {
        blob = file;
      } else {
        blob = await toBlob(c, "image/png");
        if (blob && blob.size > MEDIA_LIMITS.sticker) blob = await toBlob(c, "image/webp", 0.9);
      }
      if (!blob) throw new Error("Couldn't create the sticker.");
      if (blob.size > MEDIA_LIMITS.sticker) throw new Error("That sticker is too large. Try a simpler image.");
      onSend(blob, save);
    } catch (e) {
      onNotice((e as Error).message);
      setBusy(false);
    }
  }

  const tab = (id: Mode, label: string, Icon: typeof Type) => (
    <button
      type="button"
      role="tab"
      aria-selected={mode === id}
      onClick={() => setMode(id)}
      className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-medium transition ${
        mode === id ? "bg-surface text-fg shadow-sm ring-1 ring-line" : "text-muted hover:text-fg"
      }`}
    >
      <Icon className="h-4 w-4" /> {label}
    </button>
  );

  const chip = (active: boolean) =>
    `rounded-lg px-3 py-1.5 text-sm font-medium transition ${active ? "bg-pine text-white dark:bg-mint dark:text-ink" : "bg-surface-2 text-muted hover:text-fg"}`;

  return (
    <Modal
      wide
      title="New sticker"
      onClose={onClose}
      icon={
        <OptionIcon color="#02a698" size="sm">
          <Sticker className="h-4 w-4" />
        </OptionIcon>
      }
      footer={
        <>
          <label className="mr-auto flex cursor-pointer items-center gap-2 text-sm text-muted">
            <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} className="h-4 w-4 accent-[#1da851]" />
            Save to My Stickers
          </label>
          <button type="button" onClick={onClose} className={secondaryButton}>
            Cancel
          </button>
          <button type="button" onClick={send} disabled={!ready || busy} className={primaryButton}>
            <Sticker className="h-4 w-4" /> Send sticker
          </button>
        </>
      }
    >
      <div className="mb-4 flex gap-1 rounded-xl bg-surface-2 p-1" role="tablist">
        {tab("image", "From image", ImagePlus)}
        {tab("emoji", "Emoji / text badge", Type)}
      </div>

      <div className="grid gap-5 sm:grid-cols-[200px_1fr]">
        {/* Preview on a checkerboard so transparency is visible */}
        <div
          className="mx-auto flex aspect-square w-[200px] items-center justify-center overflow-hidden rounded-xl border border-line"
          style={{ background: "repeating-conic-gradient(rgba(128,128,128,0.18) 0 25%, transparent 0 50%) 0 0 / 20px 20px" }}
        >
          {mode === "image" && !image ? (
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              className="flex h-full w-full flex-col items-center justify-center gap-2 text-sm text-muted hover:text-fg"
            >
              <ImagePlus className="h-8 w-8" />
              Choose an image
            </button>
          ) : (
            <canvas ref={canvas} width={SIZE} height={SIZE} className="h-full w-full" aria-label="Sticker preview" />
          )}
        </div>

        <div className="space-y-4">
          {mode === "image" ? (
            <>
              <input
                ref={fileInput}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  if (f.size > 15 * 1048576) return onNotice("That image is too large (max 15 MB).");
                  setFile(f);
                }}
              />
              <button type="button" onClick={() => fileInput.current?.click()} className={`${secondaryButton} w-full border border-line`}>
                <ImagePlus className="h-4 w-4" /> {file ? "Choose a different image" : "Upload image"}
              </button>
              <div>
                <span className={labelClass}>Fit</span>
                <div className="flex gap-2">
                  <button type="button" className={chip(fit === "contain")} onClick={() => setFit("contain")}>
                    Whole image
                  </button>
                  <button type="button" className={chip(fit === "cover")} onClick={() => setFit("cover")}>
                    Crop to square
                  </button>
                </div>
              </div>
              <div>
                <span className={labelClass}>Shape</span>
                <div className="flex gap-2">
                  {(["original", "rounded", "circle"] as Shape[]).map((s) => (
                    <button key={s} type="button" className={chip(shape === s)} onClick={() => setShape(s)}>
                      {s === "original" ? "Original" : s === "rounded" ? "Rounded" : "Circle"}
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-xs text-muted">Transparent PNGs keep their transparency. GIFs stay animated with “Original”.</p>
            </>
          ) : (
            <>
              <div>
                <span className={labelClass}>Emoji</span>
                <button
                  type="button"
                  onClick={(e) => setEmojiAnchor(e.currentTarget)}
                  className="inline-flex items-center gap-3 rounded-xl border border-line bg-surface-2 px-3 py-2 hover:bg-surface-3"
                >
                  <span className="text-3xl leading-none">{emoji}</span>
                  <span className="inline-flex items-center gap-1 text-sm text-muted">
                    <Smile className="h-4 w-4" /> Change
                  </span>
                </button>
              </div>
              <div>
                <label className={labelClass} htmlFor="sticker-text">
                  Text <span className="font-normal normal-case">(optional)</span>
                </label>
                <input
                  id="sticker-text"
                  className={fieldClass}
                  value={text}
                  maxLength={24}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="e.g. LGTM!"
                  autoComplete="off"
                />
              </div>
              <div className="flex flex-wrap gap-6">
                <div>
                  <span className={labelClass}>Text color</span>
                  <div className="flex gap-1.5">
                    {TEXT_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setTextColor(c)}
                        aria-label={`Text color ${c}`}
                        aria-pressed={textColor === c}
                        className={`h-7 w-7 rounded-full border border-line ${textColor === c ? "ring-2 ring-mint ring-offset-2 ring-offset-surface" : ""}`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                </div>
                <div>
                  <span className={labelClass}>Badge</span>
                  <div className="flex gap-1.5">
                    {BADGES.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => setBadge(b.id)}
                        aria-label={`Badge ${b.label}`}
                        aria-pressed={badge === b.id}
                        className={`h-7 w-7 rounded-lg border border-line ${badge === b.id ? "ring-2 ring-mint ring-offset-2 ring-offset-surface" : ""}`}
                        style={
                          b.color
                            ? { backgroundColor: b.color }
                            : { background: "repeating-conic-gradient(rgba(128,128,128,0.3) 0 25%, transparent 0 50%) 0 0 / 8px 8px" }
                        }
                      />
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Saved stickers */}
      <div className="mt-6 border-t border-line pt-4">
        <div className="mb-2 flex items-baseline justify-between">
          <span className={labelClass}>My Stickers</span>
          <span className="text-xs text-muted">
            {saved.length}/{MAX_STICKERS} · also in the emoji picker
          </span>
        </div>
        {saved.length === 0 ? (
          <p className="text-sm text-muted">Stickers you save show up here and under “My Stickers” in the emoji picker.</p>
        ) : (
          <ul className="grid grid-cols-5 gap-2 sm:grid-cols-6">
            {saved.map((s) => (
              <li key={s.id} className="group relative">
                <button
                  type="button"
                  onClick={() => onSendSaved(s.id)}
                  className="flex aspect-square w-full items-center justify-center rounded-lg bg-surface-2 p-1 transition hover:bg-surface-3"
                  title="Send this sticker"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- local saved sticker */}
                  <img src={s.url} alt="Saved sticker" className="max-h-full max-w-full object-contain" draggable={false} />
                </button>
                <button
                  type="button"
                  onClick={() => removeSticker(s.id)}
                  className="absolute -top-1.5 -right-1.5 hidden h-6 w-6 items-center justify-center rounded-full bg-rose-600 text-white shadow group-hover:flex focus:flex"
                  aria-label="Delete saved sticker"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {emojiAnchor && (
        <EmojiPopover
          anchor={emojiAnchor}
          label="Pick an emoji for the sticker"
          onPick={(e) => {
            setEmoji(e);
            setEmojiAnchor(null);
          }}
          onClose={() => setEmojiAnchor(null)}
        />
      )}
    </Modal>
  );
}
