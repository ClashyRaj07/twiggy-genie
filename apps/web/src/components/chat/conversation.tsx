"use client";

import { useEffect, useRef } from "react";
import type { ConfirmRequest } from "@/agent/confirmation-gate";
import { ConfirmCard } from "@/components/orders/confirm-card";
import { ReplyText } from "./reply-text";
import { ToolTrace } from "./tool-trace";
import type { Turn } from "./use-genie-chat";

const SUGGESTIONS = [
  "Something spicy under ₹300 that arrives in 30 minutes",
  "A light Jain lunch",
  "What's good for a rainy evening?",
  "Order my usual",
];

type ConversationProps = {
  turns: Turn[];
  confirmation: ConfirmRequest | null;
  busy: boolean;
  onSend: (message: string) => void;
  onAnswer: (approved: boolean) => void;
};

export function Conversation({ turns, confirmation, busy, onSend, onAnswer }: ConversationProps) {
  const end = useRef<HTMLDivElement>(null);
  const lastTurn = turns.at(-1);
  // Keep the newest text, tool step or confirmation card in view as it streams in.
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  });

  if (turns.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 text-center">
        <p className="text-lg font-medium">What would you like to eat?</p>
        <div className="flex max-w-xl flex-wrap justify-center gap-2">
          {SUGGESTIONS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => onSend(suggestion)}
              className="rounded-full border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-100"
            >
              {suggestion}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 space-y-6 overflow-y-auto px-4 py-6">
      {turns.map((turn) => (
        <article key={turn.id} className="space-y-3">
          <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-emerald-600 px-4 py-2 text-white">
            {turn.said}
          </p>
          <ToolTrace steps={turn.steps} />
          {turn.reply && <ReplyText text={turn.reply} />}
          {turn.failed && <p className="text-sm text-rose-700">{turn.failed}</p>}
          {busy && turn === lastTurn && !turn.reply && !turn.failed && (
            <p className="text-sm text-neutral-400" aria-live="polite">
              Genie is working…
            </p>
          )}
        </article>
      ))}
      {confirmation && <ConfirmCard request={confirmation} busy={busy} onAnswer={onAnswer} />}
      <div ref={end} />
    </div>
  );
}
