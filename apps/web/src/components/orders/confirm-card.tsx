import type { ConfirmRequest } from "@/agent/confirmation-gate";

type ConfirmCardProps = { request: ConfirmRequest; busy: boolean; onAnswer: (approved: boolean) => void };

// The order preview Genie pauses on. Nothing is placed until the user presses the button (or types a plain yes);
// above their budget or ₹2,000 they are asked a second time with the reasons.
export function ConfirmCard({ request, busy, onAnswer }: ConfirmCardProps) {
  const { preview, kind } = request;
  const again = kind === "reconfirm_order";

  return (
    <section
      aria-label="Confirm your order"
      className={`rounded-2xl border p-4 shadow-sm ${again ? "border-amber-300 bg-amber-50" : "border-emerald-200 bg-white"}`}
    >
      <h2 className="font-semibold">{again ? "Please confirm once more" : `Order from ${preview.restaurant.name}?`}</h2>
      {again ? (
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-amber-900">
          {preview.reconfirmation_reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      ) : (
        <ul className="mt-3 divide-y divide-neutral-100 text-sm">
          {preview.items.map((item) => (
            <li key={item.dish_id} className="flex justify-between gap-3 py-1.5">
              <span>
                {item.quantity} × {item.name}
              </span>
              <span className="tabular-nums">₹{item.line_total}</span>
            </li>
          ))}
        </ul>
      )}
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-neutral-500">Total</dt>
        <dd className="font-semibold tabular-nums">₹{preview.total}</dd>
        <dt className="text-neutral-500">Arrives in</dt>
        <dd>about {preview.eta_minutes} min</dd>
        <dt className="text-neutral-500">Deliver to</dt>
        <dd>{preview.delivery_address}</dd>
      </dl>
      <div className="mt-4 flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => onAnswer(true)}
          className="rounded-full bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          {again ? "Yes, place it anyway" : "Place order"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => onAnswer(false)}
          className="rounded-full border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-100 disabled:opacity-50"
        >
          Not now
        </button>
      </div>
    </section>
  );
}
