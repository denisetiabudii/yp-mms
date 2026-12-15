import "server-only";

import { getSessionState } from "@/lib/auth/session";
import { isNewAccount } from "@/lib/greeting";
import { createClient } from "@/lib/supabase/server";

/** Bahan sapaan pengguna yang sedang masuk. Jam server dipakai sampai peramban memberi jamnya sendiri. */
export async function loadGreeting() {
  const session = await getSessionState();

  if (session.status !== "ok") return null;

  const { data } = await (await createClient()).from("profiles").select("created_at").eq("id", session.user.id).maybeSingle();
  const serverHour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "Asia/Jakarta" }).format(new Date()));

  return { id: session.user.id, name: session.user.fullName, isNew: isNewAccount((data as { created_at?: string } | null)?.created_at), serverHour };
}
