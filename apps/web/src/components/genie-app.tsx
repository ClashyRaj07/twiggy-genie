"use client";

import type { Cart, Profile } from "@twiggy/shared";
import { useRouter } from "next/navigation";
import { CartPanel } from "@/components/cart/cart-panel";
import { Composer } from "@/components/chat/composer";
import { Conversation } from "@/components/chat/conversation";
import { useGenieChat } from "@/components/chat/use-genie-chat";

export function GenieApp({ profile, initialCart }: { profile: Profile; initialCart: Cart }) {
  const router = useRouter();
  const chat = useGenieChat(initialCart);
  const allergies = profile.allergens.length > 0 ? `no ${profile.allergens.join(", ")}` : "no allergies";

  const signOut = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  };

  return (
    <div className="mx-auto flex h-dvh max-w-6xl flex-col">
      <header className="flex items-center justify-between gap-3 border-b border-neutral-200 px-4 py-3">
        <div>
          <h1 className="text-lg font-semibold">Twiggy Genie</h1>
          <p className="text-xs text-neutral-500">
            {profile.diet} · {allergies} · {profile.city}
            {profile.budget !== null && ` · ₹${profile.budget} budget`}
          </p>
        </div>
        <div className="flex gap-2 text-sm">
          <button type="button" onClick={chat.startOver} className="rounded-full px-3 py-1.5 hover:bg-neutral-100">
            New chat
          </button>
          <button type="button" onClick={signOut} className="rounded-full px-3 py-1.5 hover:bg-neutral-100">
            Sign out
          </button>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 lg:grid-cols-[1fr_20rem]">
        <main className="flex min-h-0 flex-col">
          <Conversation
            turns={chat.turns}
            confirmation={chat.confirmation}
            busy={chat.busy}
            onSend={chat.send}
            onAnswer={chat.answer}
          />
          <Composer busy={chat.busy} onSend={chat.send} />
        </main>
        <div className="hidden overflow-y-auto border-l border-neutral-200 bg-neutral-50 p-4 lg:block">
          <CartPanel cart={chat.cart} lastOrder={chat.lastOrder} />
        </div>
      </div>
    </div>
  );
}
