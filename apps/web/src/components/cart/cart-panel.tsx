import type { Cart, Order } from "@twiggy/shared";

// The live cart: updated from the tool results as Genie edits it, plus the latest order once one is placed.
export function CartPanel({ cart, lastOrder }: { cart: Cart; lastOrder: Order | null }) {
  return (
    <aside className="space-y-4">
      <section className="rounded-2xl border border-neutral-200 bg-white p-4">
        <h2 className="font-semibold">Your cart</h2>
        {cart.restaurant ? (
          <>
            <p className="mt-0.5 text-sm text-neutral-500">
              {cart.restaurant.name}
              {cart.eta_minutes !== null && ` · about ${cart.eta_minutes} min`}
            </p>
            <ul className="mt-3 divide-y divide-neutral-100 text-sm">
              {cart.items.map((item) => (
                <li key={item.dish_id} className="py-2">
                  <div className="flex justify-between gap-3">
                    <span>
                      {item.quantity} × {item.name}
                    </span>
                    <span className="tabular-nums">₹{item.line_total}</span>
                  </div>
                  {item.blocked_reasons.length > 0 && (
                    <p className="text-xs text-rose-700">Not allowed: {item.blocked_reasons.join("; ")}</p>
                  )}
                </li>
              ))}
            </ul>
            <div className="mt-2 flex justify-between border-t border-neutral-200 pt-2 font-semibold">
              <span>Total</span>
              <span className="tabular-nums">₹{cart.total}</span>
            </div>
            {cart.needs_reconfirmation && (
              <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">
                {cart.reconfirmation_reasons.join("; ")}. Genie will ask you twice before ordering.
              </p>
            )}
          </>
        ) : (
          <p className="mt-1 text-sm text-neutral-500">Empty. Tell Genie what you feel like eating.</p>
        )}
      </section>

      {lastOrder && (
        <section className="rounded-2xl border border-neutral-200 bg-white p-4 text-sm">
          <h2 className="font-semibold">Latest order</h2>
          <p className="mt-1 text-neutral-600">
            {lastOrder.restaurant.name} · ₹{lastOrder.total}
          </p>
          <p className="mt-1 font-medium text-emerald-700">{lastOrder.status.replaceAll("_", " ").toLowerCase()}</p>
        </section>
      )}
    </aside>
  );
}
