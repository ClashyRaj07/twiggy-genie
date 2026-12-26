"use client";

import { ALLERGENS, CITIES, DIETS } from "@twiggy/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { AuthCard, buttonClass, Field, inputClass } from "@/components/auth/auth-card";
import { submitAuth } from "@/components/auth/submit-auth";

const DIET_LABELS: Record<(typeof DIETS)[number], string> = {
  veg: "Vegetarian",
  eggetarian: "Eggetarian",
  nonveg: "Non-vegetarian",
  jain: "Jain",
};

export default function SignupPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const budget = String(form.get("budget") ?? "").trim();
    setBusy(true);
    const failure = await submitAuth("/api/auth/signup", {
      email: form.get("email"),
      password: form.get("password"),
      diet: form.get("diet"),
      allergens: form.getAll("allergens"),
      city: form.get("city"),
      address_line: form.get("address_line"),
      budget: budget ? Number(budget) : null,
    });
    setBusy(false);
    if (failure) {
      setError(failure);
      return;
    }
    router.replace("/");
    router.refresh();
  };

  return (
    <AuthCard title="Create your account" subtitle="Genie uses your diet and allergies on every order.">
      <form onSubmit={onSubmit} className="space-y-4">
        <Field id="email" label="Email">
          <input id="email" name="email" type="email" autoComplete="email" required className={inputClass} />
        </Field>
        <Field id="password" label="Password (at least 8 characters)">
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
            className={inputClass}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field id="diet" label="Diet">
            <select id="diet" name="diet" defaultValue="veg" className={inputClass}>
              {DIETS.map((diet) => (
                <option key={diet} value={diet}>
                  {DIET_LABELS[diet]}
                </option>
              ))}
            </select>
          </Field>
          <Field id="city" label="City">
            <select id="city" name="city" defaultValue="Bengaluru" className={inputClass}>
              {CITIES.map((city) => (
                <option key={city}>{city}</option>
              ))}
            </select>
          </Field>
        </div>
        <fieldset className="text-sm">
          <legend className="font-medium text-neutral-700">Allergies</legend>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            {ALLERGENS.map((allergen) => (
              <label key={allergen} className="flex items-center gap-1.5">
                <input type="checkbox" name="allergens" value={allergen} className="accent-emerald-600" />
                {allergen.replace("_", " ")}
              </label>
            ))}
          </div>
        </fieldset>
        <Field id="address_line" label="Delivery address">
          <input
            id="address_line"
            name="address_line"
            autoComplete="street-address"
            required
            minLength={3}
            className={inputClass}
          />
        </Field>
        <Field id="budget" label="Budget per order in ₹ (optional)">
          <input id="budget" name="budget" type="number" min={1} step={1} className={inputClass} />
        </Field>
        {error && (
          <p role="alert" className="text-sm text-rose-700">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy} className={buttonClass}>
          {busy ? "Creating your account…" : "Create account"}
        </button>
      </form>
      <p className="mt-4 text-center text-sm text-neutral-500">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-emerald-700 hover:underline">
          Sign in
        </Link>
      </p>
    </AuthCard>
  );
}
