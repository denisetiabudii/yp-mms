import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";

import { safeNextPath } from "@/lib/auth/redirect";
import { createClient } from "@/lib/supabase/server";

/** Awal masuk dengan Google: pengguna dikirim ke Google, lalu kembali ke /auth/callback. */
export async function GET(request: NextRequest) {
  if (process.env.NEXT_PUBLIC_GOOGLE_LOGIN_ENABLED !== "true") redirect("/login");

  const url = new URL(request.url);
  const next = safeNextPath(url.searchParams.get("next"));
  const supabase = await createClient();
  // Alamat kembali diperiksa Supabase terhadap daftar Redirect URL proyek; alamat di luar daftar ditolak.
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${url.origin}/auth/callback?next=${encodeURIComponent(next)}`, queryParams: { prompt: "select_account" } },
  });

  if (error || !data.url) redirect("/login?reason=google-failed");

  redirect(data.url);
}
