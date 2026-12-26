"use client";

import { type FormEvent, type KeyboardEvent, useState } from "react";

export function Composer({ busy, onSend }: { busy: boolean; onSend: (message: string) => void }) {
  const [text, setText] = useState("");

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    const message = text.trim();
    if (!message || busy) return;
    onSend(message);
    setText("");
  };

  // Enter sends; Shift+Enter starts a new line.
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) submit(event);
  };

  return (
    <form onSubmit={submit} className="flex items-end gap-2 border-t border-neutral-200 bg-white p-3">
      <label htmlFor="message" className="sr-only">
        Message Genie
      </label>
      <textarea
        id="message"
        rows={1}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder="Ask for anything, in English or Hinglish"
        className="max-h-40 flex-1 resize-none rounded-2xl border border-neutral-300 px-4 py-2.5 outline-none focus:border-emerald-500"
      />
      <button
        type="submit"
        disabled={busy || !text.trim()}
        className="rounded-full bg-emerald-600 px-5 py-2.5 font-medium text-white hover:bg-emerald-700 disabled:opacity-40"
      >
        Send
      </button>
    </form>
  );
}
