import { redirect } from "next/navigation";

import { getSessionState } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

import { AccountView } from "./account-view";

export const metadata = { title: "Akun Saya | YP-MMS" };

export default async function AccountPage() {
  const session = await getSessionState();

  if (session.status !== "ok") redirect("/login");

  const { user } = session;

  const supabase = await createClient();
  const own = await supabase.from("user_assignments").select("positions(name), org_nodes(name)").eq("user_id", user.id);

  if (own.error) throw new Error(`Gagal memuat penugasan: ${own.error.code ?? own.error.message}`);

  const assignments = ((own.data ?? []) as unknown as { positions: { name: string } | null; org_nodes: { name: string } | null }[]).map((a) => `${a.positions?.name ?? "Tanpa jabatan"} — ${a.org_nodes?.name ?? ""}`);

  return <AccountView fullName={user.fullName} email={user.email} roleLabel={user.roleLabel} assignments={assignments} />;
}
