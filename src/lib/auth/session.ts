import { cache } from "react";

import { isAppRole, ROLE_LABELS, type AppRole } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";

export type CurrentUser = {
  id: string;
  email: string;
  fullName: string;
  role: AppRole;
  roleLabel: string;
  /** Hanya Super Admin: null = Super Admin Grup (wewenang penuh); terisi = Super Admin Unit/turunan dengan cakupan node itu. */
  adminScope?: { nodeId: string; nodeName: string } | null;
};

export type SessionState =
  | { status: "anonymous" }
  /** Akun undangan yang baru mengklik tautan: ada sesi, belum membuat kata sandi. Tidak boleh memakai apa pun selain halaman kata sandi. */
  | { status: "needs-password" }
  | { status: "blocked"; reason: "no-profile" | "inactive" }
  | { status: "ok"; user: CurrentUser };

/** Isi fungsi database session_context(): semua yang dibutuhkan kerangka halaman untuk mengenali pengguna dan hak fiturnya. */
export type SessionContext = {
  profile: { full_name: string; role: string; is_active: boolean } | null;
  password_set: boolean | null;
  session_valid: boolean | null;
  admin_scope: { node_id: string; node_name: string | null } | null;
  auditor: boolean | null;
  unit_approver: boolean | null;
  has_assignment: boolean;
};

/**
 * Konteks sesi dalam SATU panggilan database (migrasi 20270217000000), dibagi getSessionState dan getFeatureAccess dalam satu request.
 * `null` = fungsinya belum diterapkan atau gagal: pemanggil memakai kueri terpisah seperti sebelumnya, jadi aturan tidak berubah.
 */
export const loadSessionContext = cache(async (): Promise<SessionContext | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("session_context");

  if (error || !data || typeof data !== "object" || Array.isArray(data)) return null;

  return data as SessionContext;
});

/**
 * Status sesi untuk Server Component. Identitas diverifikasi lewat
 * getClaims(); profil/role dibaca dari tabel profiles (dibatasi RLS).
 * cache() membuat query hanya berjalan sekali per request.
 */
export const getSessionState = cache(async (): Promise<SessionState> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;

  if (!claims?.sub) return { status: "anonymous" };

  // Satu panggilan untuk profil, kata sandi, keabsahan sesi, dan cakupan admin; bila fungsinya belum ada, tiga kueri terpisah
  // (tidak saling bergantung: satu putaran jaringan, bukan tiga berurutan).
  const ctx = await loadSessionContext();
  const [{ data: profile }, { data: passwordSet, error: passwordError }, sessionValid] = ctx
    ? [{ data: ctx.profile }, { data: ctx.password_set, error: null }, { data: ctx.session_valid }]
    : await Promise.all([
        supabase.from("profiles").select("full_name, role, is_active").eq("id", claims.sub).maybeSingle(),
        supabase.rpc("my_password_set"),
        supabase.rpc("is_session_valid"),
      ]);

  // Diperiksa PALING AWAL: sesi tanpa kata sandi juga ditolak database (migrasi 20270122000000), jadi profilnya tidak selalu terbaca.
  // Galat pemeriksaan tidak mengunci semua orang; penegaknya is_session_valid() di database.
  if (passwordError) console.error("[sesi] my_password_set gagal:", passwordError.code ?? "tanpa kode");
  else if (passwordSet !== true) return { status: "needs-password" };

  const role: unknown = profile?.role;

  if (!profile || !isAppRole(role)) return { status: "blocked", reason: "no-profile" };
  if (!profile.is_active) return { status: "blocked", reason: "inactive" };

  // Baris profil sendiri terbaca walau sesinya tidak sah (belum memasukkan kode 2 langkah, sudah keluar, atau dicabut). Aksi server
  // dapat dipanggil lewat halaman publik yang tidak diperiksa proxy, jadi keabsahan sesi diperiksa juga di sini.
  if (sessionValid.data === false) return { status: "anonymous" };

  // Cakupan administrasi (Tahap C). Tabel belum ada (migrasi belum diterapkan) atau tanpa baris = Super Admin Grup.
  let adminScope: CurrentUser["adminScope"] = null;

  if (role === "super_admin" && ctx) {
    if (ctx.admin_scope) adminScope = { nodeId: ctx.admin_scope.node_id, nodeName: ctx.admin_scope.node_name ?? "" };
  } else if (role === "super_admin") {
    const { data: scope } = await supabase.from("admin_scopes").select("org_node_id, org_nodes(name)").eq("user_id", claims.sub).maybeSingle();
    const node = scope?.org_nodes as { name: string } | { name: string }[] | null | undefined;

    if (scope) adminScope = { nodeId: scope.org_node_id as string, nodeName: (Array.isArray(node) ? node[0]?.name : node?.name) ?? "" };
  }

  return {
    status: "ok",
    user: {
      id: claims.sub,
      email: typeof claims.email === "string" ? claims.email : "",
      fullName: profile.full_name,
      role,
      // Super Admin Unit tidak boleh tampil sebagai "Super Admin Grup" (label role akun): sebut unitnya.
      roleLabel: adminScope ? `Super Admin Unit${adminScope.nodeName ? ` · ${adminScope.nodeName}` : ""}` : role === "super_admin" ? "Super Admin Grup" : ROLE_LABELS[role],
      adminScope,
    },
  };
});
