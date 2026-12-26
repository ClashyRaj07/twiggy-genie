"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { AuthCard, buttonClass, Field, inputClass } from "@/components/auth/auth-card";
import { submitAuth } from "@/components/auth/submit-auth";

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    const failure = await submitAuth("/api/auth/login", { email: form.get("email"), password: form.get("password") });
    setBusy(false);
    if (failure) {
      setError(failure);
      return;
    }
    router.replace("/");
    router.refresh();
  };

  return (
    <AuthCard title="Sign in to Twiggy Genie" subtitle="Order food by chatting, in English or Hinglish.">
      <form onSubmit={onSubmit} className="space-y-4">
        <Field id="email" label="Email">
          <input id="email" name="email" type="email" autoComplete="email" required className={inputClass} />
        </Field>
        <Field id="password" label="Password">
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            className={inputClass}
          />
        </Field>
        {error && (
          <p role="alert" className="text-sm text-rose-700">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy} className={buttonClass}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
      <p className="mt-4 text-center text-sm text-neutral-500">
        New here?{" "}
        <Link href="/signup" className="font-medium text-emerald-700 hover:underline">
          Create an account
        </Link>
      </p>
    </AuthCard>
  );
}
