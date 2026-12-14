import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";

import { mfaPending } from "@/lib/auth/mfa";
import { safeNextPath } from "@/lib/auth/redirect";
import { completeSignIn } from "@/lib/auth/sign-in";
import { createClient } from "@/lib/supabase/server";

/** Kembali dari Google. Hanya akun yang SUDAH diundang (punya profil aktif) yang diteruskan; Google tidak membuat akun. */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const next = safeNextPath(searchParams.get("next"));

  if (process.env.NEXT_PUBLIC_GOOGLE_LOGIN_ENABLED !== "true") redirect("/login");
  if (!code) redirect("/login?reason=google-unregistered");

  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);

  if (error || !data.user) redirect("/login?reason=google-failed");

  if (await mfaPending(supabase)) redirect(`/login/verifikasi?next=${encodeURIComponent(next)}`);

  const { data: profile } = await supabase.from("profiles").select("is_active").eq("id", data.user.id).maybeSingle();

  if (!profile?.is_active) {
    await supabase.auth.signOut({ scope: "local" });
    redirect("/login?reason=google-unregistered");
  }

  await completeSignIn(supabase);
  redirect(next);
}
