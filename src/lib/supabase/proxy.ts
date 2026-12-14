import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { isAppRole, type AppRole } from "@/lib/auth/roles";
import { routeAccess } from "@/lib/auth/route-access";

import { getSupabaseEnv } from "./env";

/**
 * Halaman yang boleh dibuka tanpa login. Selain ini WAJIB login
 * (default deny, PRD 5.1).
 */
// "/api/notifications/dispatch" dipanggil penjadwal tanpa sesi dan dilindungi sendiri oleh CRON_SECRET (selalu menolak tanpanya).
const PUBLIC_PATHS = ["/login", "/forgot-password", "/auth/confirm", "/auth/google", "/auth/callback", "/api/notifications/dispatch", "/manifest.webmanifest"];

function isPublic(pathname: string) {
  return PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

/** Catatan audit "Sesi berakhir" oleh sistem. Dicoba satu kali dengan batas waktu pendek; tidak pernah melempar. */
async function recordSessionEnd(userId: string, reason: "akun_nonaktif" | "sesi_dicabut") {
  try {
    const { createAdminClient } = await import("./admin");
    const admin = createAdminClient();

    if (!admin) return;

    await Promise.race([
      admin.rpc("audit_security_event", { p_event: "Sesi berakhir", p_target: userId, p_outcome: "berhasil", p_reason: reason }),
      new Promise((resolve) => setTimeout(resolve, 1500)),
    ]);
  } catch {
    // Pencatatan audit tidak boleh menggagalkan pengakhiran sesi.
  }
}

/**
 * Menyegarkan sesi Supabase di setiap request dan melindungi halaman.
 * Identitas diverifikasi dengan getClaims() — jangan memakai getSession()
 * di sisi server karena cookie-nya tidak divalidasi ulang.
 */
export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });
  const { url, key } = getSupabaseEnv();

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options),
        );
      },
    },
  });

  // Jangan menyisipkan kode lain antara createServerClient dan getClaims().
  const { data } = await supabase.auth.getClaims();
  const isAuthenticated = !!data?.claims;
  const userId = data?.claims?.sub;
  const { pathname, search } = request.nextUrl;
  /** Role dari pembacaan profil di bawah (untuk keputusan akses rute); null bila tidak diketahui. */
  let forbiddenRole: AppRole | null = null;

  /** Redirect yang tetap membawa cookie sesi terbaru dan header cache. */
  function redirectTo(target: URL, status?: number) {
    const response = NextResponse.redirect(target, status);
    supabaseResponse.cookies.getAll().forEach((cookie) => response.cookies.set(cookie));

    for (const header of ["cache-control", "expires", "pragma"]) {
      const value = supabaseResponse.headers.get(header);
      if (value) response.headers.set(header, value);
    }

    return response;
  }

  if (!isAuthenticated && !isPublic(pathname)) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.search = "";

    if (pathname !== "/") loginUrl.searchParams.set("next", `${pathname}${search}`);

    return redirectTo(loginUrl);
  }

  // Sesi diakhiri pada request berikutnya (bukan hanya saat login, FR-001) jika:
  //  - akun dinonaktifkan atau profilnya tidak ada          -> "inactive"
  //  - sesi dicabut (keluar, keluar dari perangkat lain, atau profil diubah admin) -> "session-revoked"
  //  - status akun tidak bisa diperiksa (layanan terganggu) -> "service-error"
  // Token yang sudah terbit tetap valid sampai kedaluwarsa, jadi pemeriksaan ke
  // database di sini yang sebenarnya menutup aksesnya. Aturan akun sama dengan
  // signInAction: tanpa profil atau is_active=false ditolak.
  if (isAuthenticated && userId && !isPublic(pathname)) {
    const loadProfile = () =>
      supabase
        .from("profiles")
        .select("is_active, role")
        .eq("id", userId)
        .maybeSingle();

    // Dua pemeriksaan ini tidak saling bergantung: dijalankan bersamaan (satu putaran jaringan, bukan dua). Urutan keputusan
    // di bawah tidak berubah: galat dulu, lalu akun tidak aktif, lalu sesi tidak sah.
    const [first, sessionCheck] = await Promise.all([loadProfile(), supabase.rpc("is_session_valid")]);
    // Satu kali ulang agar galat sesaat (mis. timeout) tidak langsung mengeluarkan pengguna.
    const result = first.error ? await loadProfile() : first;

    const { data: profile, error } = result;

    // Akun undangan yang belum membuat kata sandi: database menolak sesinya (sehingga profil pun tidak terbaca). Jangan diperlakukan
    // sebagai akun nonaktif; satu-satunya halaman yang boleh dibuka adalah pembuatan kata sandi.
    if (!sessionCheck.error && sessionCheck.data !== true) {
      const password = await supabase.rpc("my_password_set");

      if (!password.error && password.data === false) {
        if (pathname === "/reset-password") return supabaseResponse;

        // Halaman lain berarti pembuatan akun ditinggalkan: sesi tautan diakhiri, bukan dipaksa kembali ke halaman kata sandi
        // (sesi yang tersimpan di peramban membuat pengguna terjebak di sana).
        const { error: signOutError } = await supabase.auth.signOut({ scope: "local" });

        if (signOutError) {
          request.cookies.getAll().filter((c) => c.name.startsWith("sb-")).forEach((c) => supabaseResponse.cookies.set(c.name, "", { path: "/", maxAge: 0 }));
        }

        const loginUrl = request.nextUrl.clone();
        loginUrl.pathname = "/login";
        loginUrl.search = "?reason=password-pending";

        return redirectTo(loginUrl, 303);
      }

      // Kata sandi/Google sudah benar tetapi kode verifikasi 2 langkah belum dimasukkan: minta kodenya, jangan keluarkan.
      const mfa = await supabase.rpc("my_mfa_pending");

      if (!mfa.error && mfa.data === true) {
        const verifyUrl = request.nextUrl.clone();
        verifyUrl.pathname = "/login/verifikasi";
        verifyUrl.search = "";
        verifyUrl.searchParams.set("next", `${pathname}${search}`);

        return redirectTo(verifyUrl, 303);
      }
    }

    forbiddenRole = profile && isAppRole(profile.role) ? profile.role : null;

    let reason: "inactive" | "session-revoked" | "service-error" | null = null;
    // "global" mencabut sesi di semua perangkat; hanya untuk akun nonaktif.
    let scope: "global" | "local" = "local";

    if (error) {
      console.error("[proxy] Gagal memeriksa status akun:", error.message);
      reason = "service-error";
    } else if (!profile || !profile.is_active) {
      reason = "inactive";
      scope = "global";
    } else {
      // Satu aturan untuk seluruh aplikasi: database yang menentukan sesi ini masih berlaku (is_session_valid).
      const session = sessionCheck;

      if (session.error) {
        console.error("[proxy] Gagal memeriksa sesi:", session.error.message);
        reason = "service-error";
      } else if (session.data !== true) {
        reason = "session-revoked";
      }
    }

    if (reason) {
      // Berakhirnya sesi karena akun dinonaktifkan atau sesi dicabut dicatat di audit (sistem sebagai pemrakarsa, akun sebagai
      // target). Server memakai kunci layanan karena sesi ini sudah tidak sah; kegagalan tidak menahan pengalihan ke login.
      if (reason !== "service-error") await recordSessionEnd(userId, reason === "inactive" ? "akun_nonaktif" : "sesi_dicabut");

      const { error: signOutError } = await supabase.auth.signOut({ scope });

      if (signOutError) {
        // Supabase tidak menghapus cookie jika pemanggilan ke server gagal. Hapus
        // manual, kalau tidak halaman login akan melempar balik ke dashboard
        // dan terjadi putaran redirect.
        request.cookies
          .getAll()
          .filter((cookie) => cookie.name.startsWith("sb-"))
          .forEach((cookie) =>
            supabaseResponse.cookies.set(cookie.name, "", { path: "/", maxAge: 0 }),
          );
      }

      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = "/login";
      loginUrl.search = "";
      loginUrl.searchParams.set("reason", reason);

      // 303 agar request POST (server action) dialihkan sebagai GET.
      return redirectTo(loginUrl, 303);
    }
  }

  // Halaman yang tidak boleh dibuka role ini dijawab HTTP 403 di sini, sebelum kode halaman berjalan dan sebelum data apa pun dibaca.
  if (isAuthenticated && userId && !isPublic(pathname) && forbiddenRole !== null && routeAccess(pathname, forbiddenRole) === "forbidden") {
    const denied = NextResponse.rewrite(new URL("/akses-ditolak", request.url), { status: 403 });

    supabaseResponse.cookies.getAll().forEach((cookie) => denied.cookies.set(cookie));
    denied.headers.set("Cache-Control", "private, no-store");

    return denied;
  }

  // Pengguna yang sudah login tidak perlu melihat halaman login lagi. HANYA untuk membuka halaman (GET): kiriman formulir masuk
  // dari tab lain (sesi sudah ada karena tab pertama masuk) diteruskan ke aksinya, bukan dialihkan, karena pengalihan membuat
  // peramban menerima balasan yang tidak dikenalinya dan aplikasi menampilkan galat.
  if (isAuthenticated && pathname === "/login" && (request.method === "GET" || request.method === "HEAD")) {
    const dashboardUrl = request.nextUrl.clone();
    dashboardUrl.pathname = "/dashboard";
    dashboardUrl.search = "";

    return redirectTo(dashboardUrl);
  }

  return supabaseResponse;
}