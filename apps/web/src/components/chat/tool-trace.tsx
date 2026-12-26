import type { ToolStep } from "./use-genie-chat";

const LABELS: Record<string, string> = {
  search_restaurants: "Search restaurants",
  get_menu: "Read menu",
  add_to_cart: "Update cart",
  view_cart: "Check cart",
  preview_order: "Preview order",
  place_order: "Place order",
  track_order: "Track order",
  cancel_order: "Cancel order",
};

const DOT: Record<ToolStep["status"], string> = {
  running: "bg-amber-400 animate-pulse",
  ok: "bg-emerald-500",
  error: "bg-rose-500",
};

// The tools Genie called during a turn, with their arguments and outcome, so every action is visible.
export function ToolTrace({ steps }: { steps: ToolStep[] }) {
  if (steps.length === 0) return null;
  return (
    <ol className="space-y-1.5 rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-xs">
      {steps.map((step) => (
        <li key={step.id} className="flex items-start gap-2">
          <span className={`mt-1 size-2 shrink-0 rounded-full ${DOT[step.status]}`} aria-hidden />
          <div className="min-w-0">
            <span className="font-medium text-neutral-800">{LABELS[step.name] ?? step.name}</span>
            {Object.keys(step.args).length > 0 && (
              <code className="ml-1.5 break-all text-neutral-500">{formatArgs(step.args)}</code>
            )}
            {step.summary && (
              <p className={step.status === "error" ? "text-rose-700" : "text-neutral-600"}>{step.summary}</p>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

function formatArgs(args: Record<string, unknown>): string {
  return Object.entries(args)
    .map(([key, value]) => `${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`)
    .join(", ");
}
