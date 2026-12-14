import { safeNextPath } from "@/lib/auth/redirect";

import { LoginForm, type LoginNotice } from "./login-form";

const NOTICES: Record<string, LoginNotice> = {
  logout: { tone: "success", text: "Anda telah keluar dari sistem." },
  "reset-success": {
    tone: "success",
    text: "Kata sandi berhasil diatur ulang. Silakan masuk dengan kata sandi baru Anda.",
  },
  "password-created": {
    tone: "success",
    text: "Kata sandi akun Anda sudah dibuat. Silakan masuk dengan email dan kata sandi tersebut.",
  },
  "link-invalid": {
    tone: "error",
    text: "Tautan tidak valid atau sudah kedaluwarsa. Minta tautan baru melalui Lupa kata sandi atau hubungi administrator.",
  },
  "password-pending": {
    tone: "info",
    text: "Pembuatan kata sandi belum selesai, jadi sesi tautan undangan ditutup. Buka Lupa kata sandi untuk menerima tautan baru, atau masuk dengan akun lain.",
  },
  // Dikirim oleh lib/supabase/proxy.ts saat sesi diakhiri.
  inactive: {
    tone: "error",
    text: "Akun Anda tidak aktif. Hubungi administrator.",
  },
  "google-unregistered": {
    tone: "error",
    text: "Akun Google tersebut belum diundang ke YP-MMS. Pakai email yang diundang administrator.",
  },
  "google-failed": {
    tone: "error",
    text: "Masuk dengan Google tidak berhasil. Coba lagi atau masuk dengan email dan kata sandi.",
  },
  "session-revoked": {
    tone: "info",
    text: "Sesi Anda diakhiri karena ada perubahan pada akun Anda. Silakan masuk kembali.",
  },
  "service-error": {
    tone: "error",
    text: "Layanan sedang terganggu, sesi Anda diakhiri demi keamanan. Coba masuk lagi beberapa saat lagi.",
  },
};

type Props = {
  // Next.js 15+: searchParams berupa Promise.
  searchParams: Promise<{ next?: string | string[]; reason?: string | string[] }>;
};

export default async function LoginPage({ searchParams }: Props) {
  const params = await searchParams;
  const reason = typeof params.reason === "string" ? params.reason : "";

  // hasOwnProperty: tanpa ini ?reason=constructor atau ?reason=toString
  // mengembalikan fungsi bawaan objek, bukan notice, dan merusak tampilan.
  const notice = Object.prototype.hasOwnProperty.call(NOTICES, reason)
    ? NOTICES[reason]
    : undefined;

  // Tombol Google hanya tampil setelah penyedia Google dikonfigurasi di Supabase (lihat docs/PANDUAN_LOGIN_KEAMANAN.md).
  return <LoginForm next={safeNextPath(params.next)} notice={notice} google={process.env.NEXT_PUBLIC_GOOGLE_LOGIN_ENABLED === "true"} />;
}