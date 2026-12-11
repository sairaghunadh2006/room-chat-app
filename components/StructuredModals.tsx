"use client";

import { useState } from "react";
import { BarChart3, CalendarDays, GripVertical, Plus, SendHorizontal, Trash2, UserRound } from "lucide-react";
import Modal, { OptionIcon, fieldClass, labelClass, primaryButton, secondaryButton } from "./Modal";
import chatConfig from "@/lib/chat-config.json";

const { poll: POLL, event: EVENT, contact: CONTACT } = chatConfig;

function Counter({ value, max }: { value: string; max: number }) {
  return (
    <span className={`text-xs tabular-nums ${value.length > max * 0.9 ? "text-rose-500" : "text-muted"}`}>
      {value.length}/{max}
    </span>
  );
}

function Footer({ onCancel, disabled, label = "Send" }: { onCancel: () => void; disabled: boolean; label?: string }) {
  return (
    <>
      <button type="button" onClick={onCancel} className={secondaryButton}>
        Cancel
      </button>
      <button type="submit" form="structured-form" disabled={disabled} className={primaryButton}>
        <SendHorizontal className="h-4 w-4" /> {label}
      </button>
    </>
  );
}

// ---------------------------------------------------------------- Contact

export type ContactDraft = { name: string; handle: string };

export function ContactModal({ onClose, onSend }: { onClose: () => void; onSend: (c: ContactDraft) => void }) {
  const [name, setName] = useState("");
  const [handle, setHandle] = useState("");
  const valid = name.trim().length > 0 && handle.trim().length > 0;

  return (
    <Modal
      title="Share contact"
      onClose={onClose}
      icon={
        <OptionIcon color="#009de2" size="sm">
          <UserRound className="h-4 w-4" />
        </OptionIcon>
      }
      footer={<Footer onCancel={onClose} disabled={!valid} />}
    >
      <form
        id="structured-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) onSend({ name: name.trim(), handle: handle.trim() });
        }}
      >
        <div>
          <label className={labelClass} htmlFor="contact-name">
            Name
          </label>
          <input
            id="contact-name"
            className={fieldClass}
            value={name}
            maxLength={CONTACT.maxName}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Priya Sharma"
            autoComplete="off"
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="contact-handle">
            Phone, email or handle
          </label>
          <input
            id="contact-handle"
            className={fieldClass}
            value={handle}
            maxLength={CONTACT.maxHandle}
            onChange={(e) => setHandle(e.target.value)}
            placeholder="+1 555 0100 · @priya · priya@example.com"
            autoComplete="off"
          />
          <p className="mt-1.5 text-xs text-muted">Phone numbers and emails get a one-tap “Message” button on the card.</p>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------- Poll

export type PollDraft = { question: string; options: string[]; multiple: boolean };

export function PollModal({ onClose, onSend }: { onClose: () => void; onSend: (p: PollDraft) => void }) {
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [multiple, setMultiple] = useState(false);

  const filled = options.map((o) => o.trim()).filter(Boolean);
  const dupes = new Set(filled.map((o) => o.toLowerCase())).size !== filled.length;
  const valid = question.trim().length > 0 && filled.length >= POLL.minOptions && !dupes;

  function setOption(i: number, value: string) {
    setOptions((prev) => {
      const next = prev.map((o, j) => (j === i ? value : o));
      // WhatsApp-style: typing in the last box adds a new empty one.
      if (i === next.length - 1 && value.trim() && next.length < POLL.maxOptions) next.push("");
      return next;
    });
  }

  function removeOption(i: number) {
    setOptions((prev) => (prev.length > 2 ? prev.filter((_, j) => j !== i) : prev.map((o, j) => (j === i ? "" : o))));
  }

  return (
    <Modal
      title="Create poll"
      onClose={onClose}
      icon={
        <OptionIcon color="#ffbc38" size="sm">
          <BarChart3 className="h-4 w-4" />
        </OptionIcon>
      }
      footer={<Footer onCancel={onClose} disabled={!valid} />}
    >
      <form
        id="structured-form"
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) onSend({ question: question.trim(), options: filled, multiple });
        }}
      >
        <div>
          <div className="flex items-baseline justify-between">
            <label className={labelClass} htmlFor="poll-question">
              Question
            </label>
            <Counter value={question} max={POLL.maxQuestion} />
          </div>
          <input
            id="poll-question"
            className={fieldClass}
            value={question}
            maxLength={POLL.maxQuestion}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask a question"
            autoComplete="off"
          />
        </div>

        <div>
          <div className="flex items-baseline justify-between">
            <span className={labelClass}>Options</span>
            <span className="text-xs text-muted">
              {filled.length}/{POLL.maxOptions}
            </span>
          </div>
          <ul className="space-y-2">
            {options.map((o, i) => (
              <li key={i} className="flex items-center gap-2">
                <GripVertical className="h-4 w-4 shrink-0 text-muted/50" aria-hidden />
                <input
                  className={fieldClass}
                  value={o}
                  maxLength={POLL.maxOption}
                  onChange={(e) => setOption(i, e.target.value)}
                  placeholder={i < 2 ? `Option ${i + 1}` : "Add option"}
                  aria-label={`Option ${i + 1}`}
                  autoComplete="off"
                />
                <button
                  type="button"
                  onClick={() => removeOption(i)}
                  className="rounded-full p-2 text-muted hover:bg-surface-2 hover:text-rose-500"
                  aria-label={`Remove option ${i + 1}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
          {options.length < POLL.maxOptions && options.every((o) => o.trim()) && (
            <button
              type="button"
              onClick={() => setOptions((p) => [...p, ""])}
              className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-mint-dark dark:text-mint"
            >
              <Plus className="h-4 w-4" /> Add option
            </button>
          )}
          {dupes && <p className="mt-2 text-xs text-rose-500">Each option must be different.</p>}
        </div>

        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-line px-3.5 py-3">
          <span>
            <span className="block text-sm font-medium">Allow multiple answers</span>
            <span className="block text-xs text-muted">People can pick more than one option.</span>
          </span>
          <input type="checkbox" className="peer sr-only" checked={multiple} onChange={(e) => setMultiple(e.target.checked)} />
          <span className="relative h-6 w-11 shrink-0 rounded-full bg-muted/40 transition peer-checked:bg-mint-dark peer-focus-visible:ring-4 peer-focus-visible:ring-mint/25 after:absolute after:top-0.5 after:left-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition-all peer-checked:after:left-[22px]" />
        </label>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------- Event

export type EventDraft = { title: string; description: string; startsAt: number; location: string };

/** Value for <input type="datetime-local"> in local time. */
function toLocalInput(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function EventModal({ onClose, onSend }: { onClose: () => void; onSend: (e: EventDraft) => void }) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [when, setWhen] = useState(() => {
    // Default: the next full hour.
    const d = new Date();
    d.setHours(d.getHours() + 1, 0, 0, 0);
    return toLocalInput(d);
  });
  const [location, setLocation] = useState("");

  const startsAt = when ? new Date(when).getTime() : NaN;
  const inPast = Number.isFinite(startsAt) && startsAt < Date.now() - 60_000;
  const valid = title.trim().length > 0 && Number.isFinite(startsAt);

  return (
    <Modal
      title="Create event"
      onClose={onClose}
      icon={
        <OptionIcon color="#f0466a" size="sm">
          <CalendarDays className="h-4 w-4" />
        </OptionIcon>
      }
      footer={<Footer onCancel={onClose} disabled={!valid} />}
    >
      <form
        id="structured-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) onSend({ title: title.trim(), description: description.trim(), startsAt, location: location.trim() });
        }}
      >
        <div>
          <div className="flex items-baseline justify-between">
            <label className={labelClass} htmlFor="event-title">
              Event name
            </label>
            <Counter value={title} max={EVENT.maxTitle} />
          </div>
          <input
            id="event-title"
            className={fieldClass}
            value={title}
            maxLength={EVENT.maxTitle}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Friday team lunch"
            autoComplete="off"
          />
        </div>
        <div>
          <div className="flex items-baseline justify-between">
            <label className={labelClass} htmlFor="event-description">
              Description <span className="font-normal normal-case">(optional)</span>
            </label>
            <Counter value={description} max={EVENT.maxDescription} />
          </div>
          <textarea
            id="event-description"
            className={`${fieldClass} min-h-[80px] resize-y`}
            value={description}
            maxLength={EVENT.maxDescription}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What's it about?"
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="event-when">
            Date &amp; time
          </label>
          <input id="event-when" type="datetime-local" className={fieldClass} value={when} onChange={(e) => setWhen(e.target.value)} />
          {inPast && <p className="mt-1.5 text-xs text-amber-600 dark:text-amber-400">That time is in the past.</p>}
        </div>
        <div>
          <label className={labelClass} htmlFor="event-location">
            Location or link <span className="font-normal normal-case">(optional)</span>
          </label>
          <input
            id="event-location"
            className={fieldClass}
            value={location}
            maxLength={EVENT.maxLocation}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="Café Rio, or https://meet.example.com/abc"
            autoComplete="off"
          />
        </div>
      </form>
    </Modal>
  );
}
