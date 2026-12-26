import { errorResponseSchema } from "@twiggy/shared";

// Posts a sign-in or sign-up form to the Commerce API (forwarded through Genie, so the session cookie lands on this
// origin). Returns null on success, or the message to show.
export async function submitAuth(
  path: "/api/auth/login" | "/api/auth/signup",
  payload: unknown,
): Promise<string | null> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  }).catch(() => null);
  if (!res) return "Twiggy could not be reached. Check your connection.";
  if (res.ok) return null;

  const failure = errorResponseSchema.safeParse(await res.json().catch(() => null));
  if (!failure.success) return `Something went wrong (HTTP ${res.status}).`;
  const { message, issues = [] } = failure.data.error;
  return issues.length > 0
    ? `${message} ${issues.map((issue) => `${issue.path}: ${issue.message}`).join("; ")}`
    : message;
}
