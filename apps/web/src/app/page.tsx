import { cartSchema, profileSchema } from "@twiggy/shared";
import { redirect } from "next/navigation";
import { GenieApp } from "@/components/genie-app";
import { getFromApi } from "@/server/commerce-api";
import { getSession } from "@/server/session";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const [profile, cart] = await Promise.all([
    getFromApi("/users/me", profileSchema, session.token),
    getFromApi("/cart", cartSchema, session.token),
  ]);
  return <GenieApp profile={profile} initialCart={cart} />;
}
