import Forbidden from "../forbidden";

export const metadata = { title: "Akses Ditolak | YP-MMS" };

/** Tujuan penulisan ulang proxy untuk HTTP 403 (lihat lib/auth/route-access). Tidak memuat data apa pun. */
export default function AccessDeniedPage() {
  return <Forbidden />;
}
