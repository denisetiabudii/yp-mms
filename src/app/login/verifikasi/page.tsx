import { redirect } from "next/navigation";

import { mfaPending } from "@/lib/auth/mfa";
import { safeNextPath } from "@/lib/auth/redirect";
import { createClient } from "@/lib/supabase/server";

import { VerifyForm } from "./verify-form";

export const metadata = { title: "Verifikasi 2 Langkah | YP-MMS" };

type Props = { searchParams: Promise<{ next?: string | string[] }> };

export default async function VerifyPage({ searchParams }: Props) {
  const { next } = await searchParams;
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();

  if (!data?.claims?.sub) redirect("/login");
  if ((await mfaPending(supabase)) !== true) redirect(safeNextPath(next));

  // Tujuan "atur ulang kata sandi" diizinkan khusus di sini: akun berverifikasi 2 langkah memasukkan kode dulu.
  const target = typeof next === "string" && next.startsWith("/reset-password") ? "/reset-password?flow=recovery" : safeNextPath(next);

  return <VerifyForm next={target} />;
}
