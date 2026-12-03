/**
 * Katalog skenario ancaman TERSIMULASI dan model kemampuan nyata YP-MMS.
 *
 * Aturan kejujuran: status kemampuan (`prevention`, `detection`) menggambarkan sistem PRODUKSI saat ini, bukan hasil
 * simulasi. Nilai "not_implemented" atau "unknown" berarti kemampuan itu belum ada atau belum terbukti; mesin simulasi
 * tidak pernah menampilkan deteksi nyata untuk lapisan seperti itu (hanya hasil HIPOTESIS yang ditandai jelas).
 *
 * Rujukan OWASP Top 10:2025: judul A01, A09, A10 diverifikasi pada situs resmi; A02-A08 mengikuti daftar resmi menurut
 * pengetahuan pengembang dan perlu diverifikasi sebelum dipakai di dokumen formal. ID teknik MITRE ATT&CK dapat berubah
 * nama antarversi; verifikasi terhadap versi yang dipakai.
 */

import type { CapabilityStatus, DetectionLayer, LayerSpec, ResponseItem, ScenarioDef, SimEnv } from "@/domain/security/types";

const S: CapabilityStatus = "supported";
const P: CapabilityStatus = "partial";
const N: CapabilityStatus = "not_supported";
const X: CapabilityStatus = "not_implemented";
const U: CapabilityStatus = "unknown";

/** Lapisan yang mengamati/mencegah. */
const L = (observe: boolean, blocks: boolean, prevention: CapabilityStatus, detection: CapabilityStatus, signal: string, limitation: string): LayerSpec => ({
  observe,
  blocks,
  prevention,
  detection,
  signal,
  limitation,
});

/** Lapisan yang secara teknis tidak dapat mengamati kejadian ini. */
const NO = (limitation: string): LayerSpec => L(false, false, N, N, "—", limitation);

export const ENV_REALITY: SimEnv = { mode: "reality", appControl: "effective", dbControl: "effective", auditLog: "available", independent: "down" };
export const ENV_HYPOTHETICAL: SimEnv = { mode: "hypothetical", appControl: "effective", dbControl: "effective", auditLog: "available", independent: "available" };

export const ENV_PRESETS: { id: string; label: string; env: SimEnv }[] = [
  { id: "reality", label: "Kondisi saat ini (hanya kemampuan yang sudah ada)", env: ENV_REALITY },
  { id: "hypothetical", label: "Hipotesis: kontrol dan pemantauan yang direncanakan dianggap berfungsi", env: ENV_HYPOTHETICAL },
  { id: "audit_failed", label: "Hipotesis + pencatatan audit normal gagal", env: { ...ENV_HYPOTHETICAL, auditLog: "failed" } },
  { id: "app_bypassed", label: "Hipotesis + kontrol aplikasi dilewati", env: { ...ENV_HYPOTHETICAL, appControl: "bypassed" } },
  { id: "db_failed", label: "Hipotesis + kontrol basis data gagal", env: { ...ENV_HYPOTHETICAL, dbControl: "failed" } },
  { id: "monitor_down", label: "Hipotesis + pemantauan independen mati", env: { ...ENV_HYPOTHETICAL, independent: "down" } },
];

const INFRA_NONE = L(true, false, N, X, "Log edge/Auth/Postgres dikirim ke penyimpanan dan peringatan independen", "Belum ada pemantauan independen. Retensi dan akses log Supabase/Vercel: perlu verifikasi.");

const RESP_AUTH: ResponseItem[] = [
  { type: "automated", text: "Kunci sementara akun setelah percobaan gagal berulang (3 gagal/15 menit per email; kontrol yang ada)", existsToday: true },
  { type: "admin_action", text: "Tinjau aktivitas masuk dan sesi akun terkait; cabut sesi yang mencurigakan" },
  { type: "admin_action", text: "Nonaktifkan atau isolasi akun terdampak bila ada indikasi pengambilalihan, lalu wajibkan penggantian kata sandi" },
  { type: "dba_security_required", text: "Periksa log Auth dan log edge (bila tersedia) untuk sumber dan jumlah percobaan" },
];

const RESP_AUTHZ: ResponseItem[] = [
  { type: "automated", text: "Penolakan akses oleh pemeriksaan peran dan RLS (ada untuk fungsi admin; RLS rapat belum aktif di produksi)", existsToday: true },
  { type: "admin_action", text: "Tinjau akun pelaku dan hentikan sesinya bila perlu" },
  { type: "admin_action", text: "Verifikasi kebijakan otorisasi untuk objek yang disasar" },
  { type: "dba_security_required", text: "Tinjau hak akses basis data, grant fungsi RPC, dan kebijakan RLS" },
];

const RESP_DB: ResponseItem[] = [
  { type: "admin_action", text: "Pertahankan bukti dan jangan menghapus log apa pun" },
  { type: "dba_security_required", text: "Tinjau log PostgreSQL dan statistik kueri; pertimbangkan mengaktifkan pgaudit (tersedia, belum dipasang)" },
  { type: "dba_security_required", text: "Periksa integritas data dan bandingkan dengan cadangan" },
  { type: "dba_security_required", text: "Pertimbangkan mencabut sementara hak eksekusi RPC yang terlibat" },
];

const RESP_AUDIT: ResponseItem[] = [
  { type: "admin_action", text: "Jangan menjadikan audit log bisnis satu-satunya sumber bukti" },
  { type: "dba_security_required", text: "Bekukan perubahan; salin audit_logs dan log independen sebagai bukti" },
  { type: "dba_security_required", text: "Verifikasi integritas audit_logs terhadap salinan independen dan cadangan" },
  { type: "dba_security_required", text: "Putar kredensial peran basis data yang mungkin terkompromi" },
];

const RESP_DATA: ResponseItem[] = [
  { type: "admin_action", text: "Batasi sementara akun dan sesi yang melakukan pembacaan atau ekspor massal" },
  { type: "admin_action", text: "Putar kredensial dan token yang mungkin terekspos" },
  { type: "dba_security_required", text: "Tinjau log akses dan volume data keluar" },
  { type: "dba_security_required", text: "Konsultasikan kebutuhan pelaporan insiden data kepada pihak hukum dan pimpinan" },
];

const TN3 = (n: number) => `ext-203.0.113.${n} (alamat dokumentasi TEST-NET-3, fiktif)`;
const TN2 = (n: number) => `ext-198.51.100.${n} (alamat dokumentasi TEST-NET-2, fiktif)`;
const TN1 = (n: number) => `ext-192.0.2.${n} (alamat dokumentasi TEST-NET-1, fiktif)`;

type Base = Omit<ScenarioDef, "group" | "response" | "showcase"> & { response?: ResponseItem[]; showcase?: SimEnv };

const mk = (group: ScenarioDef["group"], defaultResponse: ResponseItem[], b: Base): ScenarioDef => ({
  ...b,
  group,
  response: b.response ?? defaultResponse,
  showcase: b.showcase ?? ENV_REALITY,
});

export const SCENARIOS: ScenarioDef[] = [
  /* ------------------------ A. Autentikasi dan identitas ------------------------ */
  mk("A", RESP_AUTH, {
    id: "SEC-01", category: "authentication", severity: "high", title: "Brute-force login",
    owasp: ["A07:2025 Authentication Failures"], mitre: ["TA0006 Credential Access · T1110.001 Password Guessing"],
    attacker: { reference: TN3(45), kind: "otomasi" },
    component: "Aksi masuk (src/app/login/actions.ts) dan RPC login_attempt_*", resource: "public.login_attempts; auth.users", operation: "login.password_guess",
    description: "Ratusan percobaan kata sandi berurutan terhadap satu akun dari satu sumber (simulasi, tanpa percobaan nyata).",
    detectionMethod: "Penghitung percobaan gagal per akun; lonjakan gagal dari satu sumber pada log edge (independen).",
    expectedDefense: "Akun dikunci sementara setelah batas gagal; tidak ada akses; Super Admin dapat melihat jejaknya.",
    layers: {
      application: L(true, true, P, P, "login_attempt_fail: penghitung dan kunci 15 menit setelah 3 gagal", "Per email (hash). Gagal-terbuka bila RPC throttle error. Hanya penghitung: bukan peristiwa terstruktur dan tanpa peringatan."),
      database: L(true, false, N, P, "Baris login_attempts (hitungan)", "Hanya penghitung. Log Auth Supabase untuk percobaan: perlu verifikasi."),
      infrastructure: INFRA_NONE,
    },
    mayBreach: false, businessAudit: false, responseCapability: P,
    limitations: "Penguncian per email dapat dipakai untuk mengunci akun korban. Tidak ada korelasi lintas akun, alamat, atau waktu.",
  }),
  mk("A", RESP_AUTH, {
    id: "SEC-02", category: "authentication", severity: "high", title: "Password spraying lintas akun",
    owasp: ["A07:2025 Authentication Failures"], mitre: ["TA0006 Credential Access · T1110.003 Password Spraying"],
    attacker: { reference: TN3(61), kind: "otomasi" },
    component: "Aksi masuk (src/app/login/actions.ts)", resource: "auth.users (banyak akun); public.login_attempts", operation: "login.spray",
    description: "Satu kata sandi umum dicoba terhadap banyak akun, satu atau dua kali per akun, agar tidak memicu penguncian per akun.",
    detectionMethod: "Korelasi lintas akun: banyak akun berbeda gagal masuk dari sumber yang sama dalam jendela waktu singkat.",
    expectedDefense: "Pola lintas akun terdeteksi, sumber dibatasi, Super Admin diberi tahu.",
    layers: {
      application: L(true, false, N, X, "Korelasi lintas akun (belum ada)", "Penguncian hanya per email; percobaan 1-2 kali per akun tidak pernah memicunya."),
      database: L(true, false, N, X, "Banyak baris login_attempts berbeda (tidak dikorelasikan)", "Tidak ada kueri atau peringatan korelasi."),
      infrastructure: INFRA_NONE,
    },
    mayBreach: true, businessAudit: false, responseCapability: X,
    limitations: "Pada kondisi saat ini serangan jenis ini tidak meninggalkan jejak yang dapat dikorelasikan.",
  }),
  mk("A", RESP_AUTH, {
    id: "SEC-03", category: "authentication", severity: "medium", title: "Pola login mencurigakan",
    owasp: ["A07:2025 Authentication Failures"], mitre: ["TA0001 Initial Access · T1078 Valid Accounts"],
    attacker: { reference: TN2(18), kind: "eksternal" },
    component: "Aksi masuk dan pengelolaan sesi", resource: "auth.sessions (konteks sesi)", operation: "login.anomalous_pattern",
    description: "Masuk berhasil dengan kredensial sah dari lokasi dan perangkat yang tidak pernah dipakai pengguna, di luar jam kerja.",
    detectionMethod: "Garis dasar perilaku per akun (lokasi, perangkat, jam) dan peringatan penyimpangan.",
    expectedDefense: "Verifikasi tambahan atau penolakan, peringatan ke Super Admin.",
    layers: {
      application: L(true, true, X, X, "Penilaian risiko masuk (belum ada)", "Tidak ada garis dasar atau verifikasi tambahan."),
      database: NO("Basis data tidak melihat lokasi atau perangkat; hanya auth.uid()."),
      infrastructure: INFRA_NONE,
    },
    mayBreach: true, businessAudit: false, responseCapability: X,
    limitations: "Deteksi anomali menghasilkan positif palsu; perlu penyetelan dan tinjauan manusia.",
    showcase: ENV_HYPOTHETICAL,
  }),
  mk("A", RESP_AUTH, {
    id: "SEC-04", category: "authentication", severity: "high", title: "Dugaan kredensial dicuri",
    owasp: ["A07:2025 Authentication Failures"], mitre: ["TA0006 Credential Access · T1110.004 Credential Stuffing", "TA0001 Initial Access · T1078 Valid Accounts"],
    attacker: { reference: TN1(203), kind: "eksternal" },
    component: "Autentikasi (Supabase Auth) dan sesi aplikasi", resource: "auth.users", operation: "login.known_leaked_credential",
    description: "Kredensial yang bocor dari layanan lain dipakai untuk masuk ke akun YP-MMS yang memakai ulang kata sandi.",
    detectionMethod: "Pemeriksaan kata sandi bocor saat pembuatan dan penggantian; deteksi pemakaian kredensial dari sumber tak lazim.",
    expectedDefense: "Kata sandi bocor ditolak sejak awal; masuk dari konteks tak lazim ditandai.",
    layers: {
      application: L(true, false, N, X, "Sinyal masuk dari konteks tak lazim (belum ada)", "Perlindungan kata sandi bocor Supabase Auth NONAKTIF (peringatan advisor)."),
      database: NO("Basis data tidak mengetahui asal kredensial."),
      infrastructure: INFRA_NONE,
    },
    mayBreach: true, businessAudit: false, responseCapability: X,
    limitations: "Penyerang memakai kredensial sah: tanpa sinyal konteks, aktivitasnya tampak normal.",
    showcase: ENV_HYPOTHETICAL,
  }),
  mk("A", RESP_AUTH, {
    id: "SEC-05", category: "authentication", severity: "high", title: "Penyalahgunaan sesi atau token akses",
    owasp: ["A07:2025 Authentication Failures"], mitre: ["TA0006 Credential Access · T1528 Steal Application Access Token", "TA0005 Defense Evasion · T1550.001 Application Access Token"],
    attacker: { reference: TN3(130), kind: "eksternal" },
    component: "Cookie sesi dan token akses (proxy.ts)", resource: "auth.sessions", operation: "session.token_replay",
    description: "Token akses yang valid dipakai ulang dari perangkat dan jaringan lain selagi pemiliknya masih masuk.",
    detectionMethod: "Pengikatan sesi ke konteks dan deteksi pemakaian bersamaan dari dua konteks; log edge independen.",
    expectedDefense: "Sesi kedua dicabut atau diminta verifikasi ulang; peringatan.",
    layers: {
      application: L(true, false, N, X, "Pengikatan sesi ke konteks (belum ada)", "Token yang masih valid diterima; hanya sesi yang sudah dicabut ditolak."),
      database: NO("Basis data hanya melihat klaim JWT yang valid, bukan asal permintaan."),
      infrastructure: INFRA_NONE,
    },
    mayBreach: true, businessAudit: false, responseCapability: P,
    limitations: "Pencabutan sesi saat peran atau status berubah sudah ada, tetapi tidak mendeteksi pemakaian ulang token.",
    showcase: ENV_HYPOTHETICAL,
    response: [...RESP_AUTH, { type: "automated", text: "Sesi dicabut saat peran atau status akun diubah (kontrol yang ada)", existsToday: true }],
  }),
  mk("A", RESP_AUTH, {
    id: "SEC-06", category: "authentication", severity: "high", title: "Kegagalan pencabutan sesi",
    owasp: ["A07:2025 Authentication Failures", "A10:2025 Mishandling of Exceptional Conditions"], mitre: ["TA0005 Defense Evasion · T1550 Use Alternate Authentication Material"],
    attacker: { reference: "internal: mantan pengguna dinonaktifkan (fiktif)", kind: "internal" },
    component: "Pemeriksaan sesi pada proxy.ts dan is_session_valid()", resource: "public.profiles (session_revoked_at); data berlapis RLS", operation: "session.revocation_bypass",
    description: "Akun dinonaktifkan atau perannya dicabut, tetapi sesi lama masih diterima karena pemeriksaan aplikasi gagal.",
    detectionMethod: "Permintaan dari sesi yang seharusnya sudah dicabut; pemeriksaan tingkat basis data pada RLS dan fungsi.",
    expectedDefense: "Pemeriksaan aplikasi menolak; bila gagal, RLS dan fungsi basis data tetap menolak.",
    layers: {
      application: L(true, true, S, X, "Pemeriksaan profil dan session_revoked_at pada setiap permintaan", "Gagal-terbuka pada pemeriksaan pencabutan di sesi.ts bila RPC password error; penolakan tidak dicatat sebagai peristiwa."),
      database: L(true, true, S, X, "is_session_valid() pada fungsi dan kebijakan", "Penolakan tidak dicatat; hanya galat izin."),
      infrastructure: INFRA_NONE,
    },
    mayBreach: true, businessAudit: false, responseCapability: S,
    limitations: "Pertahanan berlapis terbukti ada untuk fungsi admin dan tabel yang aktif; kebijakan rapat belum aktif di produksi.",
    showcase: { ...ENV_HYPOTHETICAL, appControl: "bypassed" },
  }),

  /* ------------------------ B. Otorisasi dan hak istimewa ------------------------ */
  mk("B", RESP_AUTHZ, {
    id: "SEC-07", category: "authorization", severity: "high", title: "Akses ke rapat departemen lain",
    owasp: ["A01:2025 Broken Access Control"], mitre: ["TA0009 Collection · T1213 Data from Information Repositories"],
    attacker: { reference: "internal: staf departemen lain (akun sah, fiktif)", kind: "internal" },
    component: "Halaman dan data rapat", resource: "public.meetings (baris unit lain; ID disamarkan)", operation: "meeting.read_other_department",
    description: "Pengguna sah membuka rapat milik departemen lain lewat tautan langsung.",
    detectionMethod: "Penolakan can_view_meeting() pada RLS dan pemeriksaan sisi server; pencatatan penolakan berulang.",
    expectedDefense: "Baris tidak dikembalikan (sama dengan 'tidak ada'); percobaan berulang ditandai.",
    layers: {
      application: L(true, true, X, X, "Pemeriksaan sisi server atas objek rapat", "Modul rapat produksi belum terhubung ke basis data; halaman masih memakai data prototipe."),
      database: L(true, true, X, X, "RLS can_view_meeting() (migrasi 8)", "Migrasi 8 belum diterapkan di database live; baru teruji pada PGlite."),
      infrastructure: INFRA_NONE,
    },
    mayBreach: true, businessAudit: false, responseCapability: X,
    limitations: "Kontrol dirancang dan teruji lokal, belum menjadi kemampuan produksi.",
    showcase: ENV_HYPOTHETICAL,
  }),
  mk("B", RESP_AUTHZ, {
    id: "SEC-08", category: "authorization", severity: "high", title: "IDOR / Broken Object Level Authorization",
    owasp: ["A01:2025 Broken Access Control"], mitre: ["TA0007 Discovery · T1087 Account Discovery", "TA0009 Collection · T1213"],
    attacker: { reference: "internal: akun staf dengan skrip enumerasi ID (fiktif)", kind: "internal" },
    component: "Rute dengan ID objek (rapat, notulen, tugas)", resource: "public.meetings, public.action_items (ID berurutan disamarkan)", operation: "object.enumerate_ids",
    description: "Pengguna mengganti ID pada URL untuk membaca objek orang lain dan mencoba ratusan ID.",
    detectionMethod: "Respons seragam untuk 'tidak ada' dan 'dilarang' (cegah penebakan), ditambah hitungan penolakan per sesi.",
    expectedDefense: "Setiap permintaan memeriksa hak pada objek; pola enumerasi ditandai.",
    layers: {
      application: L(true, true, X, X, "Pemeriksaan hak per objek di server", "Belum ada untuk modul rapat produksi; belum ada hitungan penolakan."),
      database: L(true, true, X, X, "RLS memfilter baris", "Migrasi 8 belum diterapkan di live."),
      infrastructure: INFRA_NONE,
    },
    mayBreach: true, businessAudit: false, responseCapability: X,
    limitations: "RLS mencegah pembacaan tetapi tidak dengan sendirinya menghasilkan peringatan enumerasi.",
    showcase: ENV_HYPOTHETICAL,
  }),
  mk("B", RESP_AUTHZ, {
    id: "SEC-09", category: "authorization", severity: "medium", title: "Staf mencoba operasi Manager atau Super Admin",
    owasp: ["A01:2025 Broken Access Control"], mitre: ["TA0004 Privilege Escalation · T1548 Abuse Elevation Control Mechanism"],
    attacker: { reference: "internal: akun staf (fiktif)", kind: "internal" },
    component: "Server Action administrasi (users, organization) dan RPC admin_*", resource: "public.profiles; RPC admin_set_user_role", operation: "admin.action_without_role",
    description: "Staf memanggil aksi administrasi (ubah peran, nonaktifkan pengguna) langsung ke server.",
    detectionMethod: "Penolakan oleh pemeriksaan peran server dan is_super_admin() pada fungsi; pencatatan penolakan.",
    expectedDefense: "Ditolak di aplikasi dan di basis data; penolakan tercatat sebagai peristiwa keamanan.",
    layers: {
      application: L(true, true, S, X, "adminContext(): peran bukan super_admin ditolak", "Penolakan hanya mengembalikan pesan; TIDAK dicatat sebagai peristiwa keamanan."),
      database: L(true, true, S, X, "admin_* memeriksa is_super_admin() (errcode 42501)", "Galat izin muncul di log Postgres bila level log mencakupnya: perlu verifikasi."),
      infrastructure: INFRA_NONE,
    },
    mayBreach: false, businessAudit: false, responseCapability: S,
    limitations: "Pencegahan terbukti ada; yang belum ada adalah catatan peristiwa percobaannya.",
  }),
  mk("B", RESP_AUTHZ, {
    id: "SEC-10", category: "authorization", severity: "critical", title: "Percobaan eskalasi hak istimewa",
    owasp: ["A01:2025 Broken Access Control"], mitre: ["TA0004 Privilege Escalation · T1068 Exploitation for Privilege Escalation", "T1548"],
    attacker: { reference: "internal: akun staf dengan permintaan manipulasi (fiktif)", kind: "internal" },
    component: "Pembaruan profil sendiri dan klaim peran", resource: "public.profiles.role (hak kolom)", operation: "profile.self_role_change",
    description: "Pengguna mencoba mengubah kolom role pada profilnya sendiri atau memalsukan klaim peran.",
    detectionMethod: "Hak kolom (hanya full_name yang dapat diubah klien) dan trigger; peristiwa percobaan diubah menjadi peringatan.",
    expectedDefense: "Perubahan ditolak oleh hak kolom; percobaan dicatat dan ditandai.",
    layers: {
      application: L(true, true, S, X, "Action akun hanya meneruskan full_name", "Tidak mencatat upaya."),
      database: L(true, true, S, X, "GRANT UPDATE (full_name) saja; role hanya lewat RPC admin", "Galat izin; pencatatan peristiwa tidak ada."),
      infrastructure: INFRA_NONE,
    },
    mayBreach: false, businessAudit: false, responseCapability: S,
    limitations: "Pencegahan terbukti; deteksi upaya belum ada.",
    showcase: ENV_HYPOTHETICAL,
  }),
  mk("B", RESP_AUTHZ, {
    id: "SEC-11", category: "authorization", severity: "high", title: "Panggilan API atau RPC langsung tanpa wewenang",
    owasp: ["A01:2025 Broken Access Control"], mitre: ["TA0001 Initial Access · T1190 Exploit Public-Facing Application"],
    attacker: { reference: TN2(77), kind: "eksternal" },
    component: "Endpoint PostgREST langsung (melewati aplikasi)", resource: "RPC public.admin_list_users, admin_delete_user", operation: "rpc.direct_call_unauthorized",
    description: "Pemegang token pengguna biasa memanggil /rest/v1/rpc/admin_* langsung, tanpa melalui aplikasi.",
    detectionMethod: "Pemeriksaan is_super_admin() di dalam fungsi; log API (edge) yang independen.",
    expectedDefense: "Fungsi menolak; panggilan langsung terlihat pada log edge.",
    layers: {
      application: NO("Panggilan melewati aplikasi sepenuhnya: aplikasi tidak melihatnya."),
      database: L(true, true, S, X, "admin_* memeriksa is_super_admin()", "Penolakan tidak menjadi peristiwa keamanan."),
      infrastructure: INFRA_NONE,
    },
    mayBreach: false, businessAudit: false, responseCapability: S,
    limitations: "Peringatan advisor: 14 fungsi SECURITY DEFINER dapat dieksekusi pengguna terautentikasi (disengaja dan dijaga pemeriksaan di dalamnya).",
    showcase: ENV_HYPOTHETICAL,
  }),
  mk("B", RESP_AUTHZ, {
    id: "SEC-12", category: "authorization", severity: "critical", title: "Upaya melewati otorisasi sisi server",
    owasp: ["A01:2025 Broken Access Control", "A06:2025 Insecure Design"], mitre: ["TA0005 Defense Evasion · T1562 Impair Defenses", "TA0004 Privilege Escalation · T1548"],
    attacker: { reference: TN3(212), kind: "eksternal" },
    component: "Server Action dan pemeriksaan peran", resource: "public.profiles, RPC admin_*", operation: "authz.server_check_bypass",
    description: "Permintaan Server Action dibuat manual agar pemeriksaan peran aplikasi terlewati.",
    detectionMethod: "Pertahanan berlapis: pemeriksaan basis data tetap berjalan bila aplikasi gagal; log edge independen mencatat permintaan.",
    expectedDefense: "Aplikasi menolak; bila lolos, basis data menolak; permintaan tetap terlihat di pemantauan independen.",
    layers: {
      application: L(true, true, S, X, "Pemeriksaan peran di tiap Server Action", "Satu-satunya jalur pemeriksaan di sisi aplikasi; kegagalannya tidak terdeteksi."),
      database: L(true, true, S, X, "Pemeriksaan ulang di fungsi dan RLS", "Menahan data tetapi tidak menghasilkan peringatan."),
      infrastructure: INFRA_NONE,
    },
    mayBreach: true, businessAudit: false, responseCapability: P,
    limitations: "Hasil C bukan bukti bahwa setiap pelanggaran kontrol akan terdeteksi; lapisan independen belum ada.",
    showcase: { ...ENV_HYPOTHETICAL, appControl: "bypassed" },
  }),

  /* ------------------------ C. Basis data dan aplikasi ------------------------ */
  mk("C", RESP_DB, {
    id: "SEC-13", category: "database", severity: "high", title: "Percobaan SQL injection",
    owasp: ["A05:2025 Injection"], mitre: ["TA0001 Initial Access · T1190 Exploit Public-Facing Application"],
    attacker: { reference: TN3(9), kind: "otomasi" },
    component: "Pencarian dan filter (src/lib/search/actions.ts), Server Action", resource: "public.* (lewat PostgREST)", operation: "input.sql_metacharacters",
    description: "Masukan berisi metakarakter SQL dikirim ke kolom pencarian dan parameter RPC (tanpa muatan nyata).",
    detectionMethod: "Parameterisasi oleh klien dan PostgREST; validasi masukan; log galat kueri dan WAF bila ada.",
    expectedDefense: "Masukan diperlakukan sebagai data; tidak ada eksekusi; pola dicatat.",
    layers: {
      application: L(true, true, S, X, "Pembersihan masukan dan kueri berparameter (ilike dengan escape)", "Tidak mencatat masukan mencurigakan."),
      database: L(true, false, N, U, "Galat kueri pada log Postgres", "Akses dan retensi log perlu verifikasi; log_min_error_statement=error."),
      infrastructure: L(true, false, X, X, "WAF atau aturan edge", "Belum ada WAF; kemampuan Vercel/Supabase: perlu verifikasi."),
    },
    mayBreach: false, businessAudit: false, responseCapability: P,
    limitations: "Kode produksi tidak merangkai SQL mentah dari masukan pengguna; deteksi tetap perlu pencatatan.",
    showcase: ENV_HYPOTHETICAL,
  }),
  mk("C", RESP_DB, {
    id: "SEC-14", category: "database", severity: "medium", title: "Eksekusi RPC mencurigakan",
    owasp: ["A01:2025 Broken Access Control"], mitre: ["TA0002 Execution · T1059 Command and Scripting Interpreter"],
    attacker: { reference: "internal: akun admin sah dipakai di luar kebiasaan (fiktif)", kind: "internal" },
    component: "RPC admin_* melalui Server Action", resource: "RPC admin_list_users, admin_set_user_role", operation: "rpc.abnormal_frequency",
    description: "Akun admin sah memanggil RPC administrasi dengan frekuensi dan urutan yang menyimpang dari kebiasaannya.",
    detectionMethod: "Garis dasar frekuensi RPC per akun dan peringatan lonjakan.",
    expectedDefense: "Penyimpangan ditandai untuk ditinjau.",
    layers: {
      application: L(true, false, N, X, "Hitungan panggilan RPC per akun", "Belum ada garis dasar."),
      database: L(true, false, N, X, "pg_stat_statements hanya agregat tanpa aktor", "Tidak dapat dikaitkan ke pengguna."),
      infrastructure: INFRA_NONE,
    },
    mayBreach: false, businessAudit: true, responseCapability: X,
    limitations: "Aksi admin yang berhasil tercatat di audit bisnis, tetapi penyimpangan polanya tidak dinilai.",
    showcase: ENV_HYPOTHETICAL,
  }),
  mk("C", RESP_DATA, {
    id: "SEC-15", category: "database", severity: "high", title: "Pola pembacaan data abnormal",
    owasp: ["A01:2025 Broken Access Control"], mitre: ["TA0009 Collection · T1119 Automated Collection"],
    attacker: { reference: "internal: akun pengguna sah dengan skrip pembaca massal (fiktif)", kind: "internal" },
    component: "Daftar dan pencarian", resource: "public.meetings, public.audit_logs (volume baca)", operation: "data.abnormal_read_volume",
    description: "Satu akun membaca ribuan baris dalam waktu singkat, jauh di atas kebiasaan pemakaian.",
    detectionMethod: "Hitungan baris dibaca per akun dan peringatan penyimpangan.",
    expectedDefense: "Lonjakan ditandai; sesi dibatasi.",
    layers: {
      application: L(true, false, N, X, "Hitungan permintaan per akun", "Belum ada."),
      database: L(true, false, N, X, "Statistik baca per peran", "pg_stat_statements agregat; pgaudit belum dipasang."),
      infrastructure: INFRA_NONE,
    },
    mayBreach: true, businessAudit: false, responseCapability: X,
    limitations: "Pembacaan yang sah menurut RLS tidak ditolak; hanya volume yang dapat menjadi sinyal.",
    showcase: ENV_HYPOTHETICAL,
  }),
  mk("C", RESP_DB, {
    id: "SEC-16", category: "database", severity: "high", title: "Modifikasi data massal tak terduga",
    owasp: ["A08:2025 Software or Data Integrity Failures"], mitre: ["TA0040 Impact · T1565.001 Stored Data Manipulation"],
    attacker: { reference: "internal: akun admin terkompromi (fiktif)", kind: "internal" },
    component: "RPC admin_set_user_assignments dan sejenisnya", resource: "public.user_assignments, public.profiles", operation: "data.bulk_update",
    description: "Ratusan penugasan dan peran diubah beruntun dalam beberapa menit oleh satu akun.",
    detectionMethod: "Audit bisnis mencatat tiap perubahan; garis dasar laju perubahan menandai lonjakan.",
    expectedDefense: "Lonjakan ditandai; perubahan dapat ditinjau dan dipulihkan.",
    layers: {
      application: L(true, false, N, X, "Laju perubahan per akun", "Tidak ada ambang atau peringatan."),
      database: L(true, false, N, P, "audit_logs per perubahan melalui write_audit()", "Mencatat tiap aksi, bukan pola massal; dapat dimanipulasi oleh pemilik tabel."),
      infrastructure: INFRA_NONE,
    },
    mayBreach: true, businessAudit: true, responseCapability: X,
    limitations: "Audit bisnis memberi jejak per aksi; tidak ada deteksi lonjakan.",
    showcase: ENV_HYPOTHETICAL,
  }),
  mk("C", RESP_DB, {
    id: "SEC-17", category: "database", severity: "critical", title: "Penghapusan data tanpa wewenang",
    owasp: ["A01:2025 Broken Access Control", "A08:2025 Software or Data Integrity Failures"], mitre: ["TA0040 Impact · T1485 Data Destruction"],
    attacker: { reference: "internal: akun admin terkompromi (fiktif)", kind: "internal" },
    component: "RPC admin_delete_user", resource: "auth.users, public.profiles (FK RESTRICT)", operation: "data.unauthorized_delete",
    description: "Percobaan menghapus akun dan riwayatnya oleh akun yang seharusnya tidak berwenang.",
    detectionMethod: "Pemeriksaan wewenang, FK RESTRICT, dan audit pada transaksi yang sama (gagal catat = gagal hapus).",
    expectedDefense: "Dihentikan; bila audit gagal, penghapusan ikut dibatalkan.",
    layers: {
      application: L(true, true, S, X, "Server Action memeriksa super_admin dan konfirmasi email", "Tidak mencatat penolakan."),
      database: L(true, true, S, P, "admin_delete_user: wewenang, FK, dan write_audit() dalam satu transaksi", "Hanya mencatat penghapusan yang berhasil atau diaudit; penolakan wewenang tidak dicatat."),
      infrastructure: INFRA_NONE,
    },
    mayBreach: false, businessAudit: true, responseCapability: S,
    limitations: "Sifat atomik audit-hapus hanya berlaku pada fungsi ini, bukan pada semua jalur basis data.",
    showcase: { ...ENV_HYPOTHETICAL, auditLog: "failed" },
  }),
  mk("C", RESP_DB, {
    id: "SEC-18", category: "database", severity: "high", title: "Miskonfigurasi keamanan basis data",
    owasp: ["A02:2025 Security Misconfiguration"], mitre: ["TA0005 Defense Evasion · T1562 Impair Defenses"],
    attacker: { reference: "tidak ada pelaku: kesalahan konfigurasi (fiktif)", kind: "internal" },
    component: "Skema dan hak akses PostgreSQL", resource: "public.* (RLS mati pada satu tabel baru; fungsi terbuka untuk anon)", operation: "config.rls_disabled",
    description: "Tabel baru dibuat tanpa RLS atau fungsi diberi hak eksekusi untuk anon.",
    detectionMethod: "Pemeriksaan linter keamanan Supabase (advisor) dan tes RLS otomatis sebelum rilis.",
    expectedDefense: "Penyimpangan ditemukan sebelum data tersentuh; rilis diblokir.",
    layers: {
      application: NO("Konfigurasi basis data tidak terlihat oleh aplikasi."),
      database: L(true, false, N, P, "Advisor keamanan Supabase (linter statis)", "Dijalankan manual, bukan terus-menerus; tidak memblokir apa pun."),
      infrastructure: L(true, false, X, X, "Perbandingan konfigurasi dengan garis dasar", "Belum ada."),
    },
    mayBreach: true, kind: "config", businessAudit: false, responseCapability: P,
    limitations: "Advisor mendeteksi konfigurasi statis; tidak melihat pembacaan yang sedang berlangsung.",
  }),
  mk("C", RESP_DB, {
    id: "SEC-19", category: "database", severity: "critical", title: "Kegagalan kebijakan RLS atau perilaku otorisasi tak terduga",
    owasp: ["A01:2025 Broken Access Control", "A06:2025 Insecure Design"], mitre: ["TA0009 Collection · T1213"],
    attacker: { reference: "internal: pengguna biasa menerima baris yang bukan haknya (fiktif)", kind: "internal" },
    component: "Kebijakan RLS dan fungsi can_view_meeting()", resource: "public.meetings (baris Rahasia)", operation: "rls.unexpected_rows",
    description: "Kebijakan RLS salah atau berubah sehingga pengguna menerima baris di luar haknya tanpa galat apa pun.",
    detectionMethod: "Tes RLS otomatis dengan peran nyata; pemeriksaan diferensial berkala (kanari); anomali volume respons.",
    expectedDefense: "Tes pra-rilis menolak rilis; kanari runtime menandai selisih.",
    layers: {
      application: NO("Aplikasi menerima hasil kueri apa adanya."),
      database: L(true, false, N, X, "Kanari RLS runtime (belum ada)", "Tes RLS hanya pra-rilis dan pada PGlite; tidak ada pemeriksaan runtime."),
      infrastructure: L(true, false, X, X, "Anomali ukuran respons pada log edge", "Belum ada."),
    },
    mayBreach: true, businessAudit: false, responseCapability: X,
    limitations: "Kegagalan RLS diam-diam tidak menghasilkan galat; hanya pembandingan eksternal yang dapat melihatnya.",
    showcase: { ...ENV_HYPOTHETICAL, dbControl: "failed" },
  }),

  /* ------------------------ D. Integritas audit dan pemantauan ------------------------ */
  mk("D", RESP_AUDIT, {
    id: "SEC-20", category: "audit_integrity", severity: "critical", title: "Percobaan mengubah audit log",
    owasp: ["A09:2025 Security Logging and Alerting Failures", "A08:2025 Software or Data Integrity Failures"], mitre: ["TA0005 Defense Evasion · T1070 Indicator Removal", "T1565.001"],
    attacker: { reference: "internal: peran basis data berhak tinggi (fiktif)", kind: "internal" },
    component: "Tabel audit_logs dan trigger audit_logs_no_change", resource: "public.audit_logs", operation: "audit.update_attempt",
    description: "UPDATE pada baris audit_logs untuk mengubah pelaku atau ringkasan suatu kejadian.",
    detectionMethod: "Trigger menolak UPDATE; salinan audit independen dibandingkan dengan tabel utama.",
    expectedDefense: "UPDATE ditolak; bila trigger dimatikan oleh peran berhak, perbedaan terlihat pada salinan independen.",
    layers: {
      application: NO("Aplikasi tidak memiliki jalur UPDATE audit; penyerang bekerja langsung di basis data."),
      database: L(true, true, P, U, "Trigger menolak UPDATE/DELETE/TRUNCATE", "Pemilik tabel atau superuser dapat mematikan trigger; tidak tahan-ubah secara kriptografis."),
      infrastructure: L(true, false, X, X, "Salinan audit independen dengan hash berantai", "Belum ada."),
    },
    mayBreach: true, kind: "audit_tamper", businessAudit: true, responseCapability: X,
    limitations: "Audit log bisnis tidak boleh menjadi satu-satunya sumber bukti. Pembuktian bergantung pada salinan di luar basis data yang sama.",
    showcase: { ...ENV_HYPOTHETICAL, dbControl: "failed" },
  }),
  mk("D", RESP_AUDIT, {
    id: "SEC-21", category: "audit_integrity", severity: "critical", title: "Percobaan menghapus audit log",
    owasp: ["A09:2025 Security Logging and Alerting Failures"], mitre: ["TA0005 Defense Evasion · T1070 Indicator Removal"],
    attacker: { reference: "internal: peran basis data berhak tinggi (fiktif)", kind: "internal" },
    component: "Tabel audit_logs (DELETE/TRUNCATE)", resource: "public.audit_logs", operation: "audit.delete_attempt",
    description: "DELETE atau TRUNCATE pada audit_logs untuk menghapus jejak, dilakukan saat pemantauan independen sedang tidak aktif.",
    detectionMethod: "Trigger menolak penghapusan; salinan independen menunjukkan baris hilang.",
    expectedDefense: "Penghapusan ditolak; bila lolos, ketiadaan baris terdeteksi lewat pembandingan independen.",
    layers: {
      application: NO("Tidak ada jalur DELETE audit pada aplikasi."),
      database: L(true, true, P, U, "Trigger menolak DELETE dan TRUNCATE", "Dapat dimatikan oleh pemilik tabel; baris yang terhapus tidak meninggalkan jejak di tabel yang sama."),
      infrastructure: L(true, false, X, X, "Salinan audit independen", "Belum ada."),
    },
    mayBreach: true, kind: "audit_tamper", businessAudit: true, responseCapability: X,
    limitations: "Tanpa salinan independen, penghapusan yang berhasil tidak dapat dibuktikan.",
    showcase: { ...ENV_HYPOTHETICAL, dbControl: "failed", independent: "down" },
  }),
  mk("D", RESP_AUDIT, {
    id: "SEC-22", category: "audit_integrity", severity: "critical", title: "Upaya menonaktifkan atau melewati pencatatan audit",
    owasp: ["A09:2025 Security Logging and Alerting Failures"], mitre: ["TA0005 Defense Evasion · T1562 Impair Defenses", "T1562.008 Cloud logs"],
    attacker: { reference: "internal: peran basis data (fiktif)", kind: "internal" },
    component: "Fungsi write_audit() dan trigger audit", resource: "public.write_audit(); trigger audit_*", operation: "audit.disable_logging",
    description: "DROP TRIGGER atau ALTER FUNCTION agar tindakan berikutnya tidak lagi tercatat di audit.",
    detectionMethod: "Pencatatan DDL (log_statement=ddl) dan perbandingan definisi fungsi dengan garis dasar.",
    expectedDefense: "Perubahan DDL tercatat dan memicu peringatan; perubahan tanpa hak ditolak.",
    layers: {
      application: NO("Perubahan DDL dilakukan di basis data, bukan lewat aplikasi."),
      database: L(true, true, P, P, "log_statement=ddl mencatat teks DDL (terverifikasi aktif)", "Hanya DDL; tidak ada peringatan; retensi dan akses log perlu verifikasi. pgaudit belum dipasang."),
      infrastructure: L(true, false, X, X, "Peringatan perubahan definisi dari log independen", "Belum ada."),
    },
    mayBreach: true, kind: "audit_tamper", businessAudit: true, responseCapability: X,
    limitations: "Peran dengan hak penuh dapat melakukan DDL yang lolos; pencatatan DDL adalah satu-satunya sinyal dan berada di platform yang sama.",
  }),
  mk("D", RESP_AUDIT, {
    id: "SEC-23", category: "audit_integrity", severity: "high", title: "Kegagalan pencatatan peristiwa keamanan",
    owasp: ["A09:2025 Security Logging and Alerting Failures", "A10:2025 Mishandling of Exceptional Conditions"], mitre: ["TA0005 Defense Evasion · T1562 Impair Defenses"],
    attacker: { reference: "kondisi sistem: tabel audit penuh atau kunci basis data (fiktif)", kind: "internal" },
    component: "Jalur penulisan audit (write_audit) pada operasi sensitif", resource: "public.audit_logs (penulisan gagal)", operation: "audit.write_failure",
    description: "Operasi sensitif terdeteksi, tetapi penulisan ke audit log normal gagal.",
    detectionMethod: "Galat penulisan audit dihitung dan dikirim ke saluran independen.",
    expectedDefense: "Operasi dibatalkan bila audit wajib; kegagalan terlihat pada saluran independen.",
    layers: {
      application: L(true, false, N, P, "Galat audit gagal dicatat ke log server (mis. 'pencatatan audit gagal')", "Hanya console.error; tidak ada penghitung atau peringatan."),
      database: L(true, true, S, P, "Fungsi admin: audit dan aksi satu transaksi, gagal catat membatalkan aksi", "Berlaku untuk fungsi admin tertentu, bukan seluruh jalur."),
      infrastructure: INFRA_NONE,
    },
    mayBreach: false, kind: "pipeline", businessAudit: true, responseCapability: P,
    limitations: "Kegagalan pencatatan pada saluran yang sama tidak dapat mencatat dirinya sendiri.",
    showcase: { ...ENV_HYPOTHETICAL, auditLog: "failed" },
  }),
  mk("D", RESP_AUDIT, {
    id: "SEC-24", category: "audit_integrity", severity: "high", title: "Pipeline pemantauan terputus",
    owasp: ["A09:2025 Security Logging and Alerting Failures"], mitre: ["TA0005 Defense Evasion · T1562.008 Disable or Modify Cloud Logs"],
    attacker: { reference: "kondisi sistem: pengiriman log berhenti (fiktif)", kind: "internal" },
    component: "Pengiriman log ke pemantauan independen", resource: "Saluran log dan peringatan independen", operation: "monitoring.pipeline_down",
    description: "Pengiriman log ke penyimpanan independen berhenti tanpa disadari.",
    detectionMethod: "Detak jantung (heartbeat) pipeline; peringatan bila tidak ada log dalam jendela waktu.",
    expectedDefense: "Ketiadaan log itu sendiri memicu peringatan melalui pemantau kedua.",
    layers: {
      application: NO("Aplikasi tidak memantau pipeline pengiriman log."),
      database: NO("Basis data tidak memantau pipeline pengiriman log."),
      infrastructure: L(true, false, X, X, "Detak jantung pipeline", "Belum ada; bila pemantau utama mati, perlu pemantau kedua (dead-man's switch)."),
    },
    mayBreach: false, kind: "pipeline", businessAudit: false, responseCapability: X,
    limitations: "Titik buta tidak terlihat dari dalam: konsol hanya dapat menampilkannya bila ada pemantau yang memeriksa pemantau.",
    showcase: { ...ENV_HYPOTHETICAL, independent: "down" },
  }),
  mk("D", RESP_AUDIT, {
    id: "SEC-25", category: "audit_integrity", severity: "medium", title: "Perubahan tak terduga pada konfigurasi keamanan",
    owasp: ["A02:2025 Security Misconfiguration"], mitre: ["TA0005 Defense Evasion · T1562.001 Disable or Modify Tools"],
    attacker: { reference: "internal: admin platform (fiktif)", kind: "internal" },
    component: "Pengaturan Auth dan hak basis data", resource: "Pengaturan Supabase Auth; hak GRANT/REVOKE", operation: "config.security_setting_changed",
    description: "Pengaturan keamanan (pendaftaran mandiri, kebijakan kata sandi, hak fungsi) diubah di luar proses rilis.",
    detectionMethod: "Pencatatan DDL untuk hak basis data; perbandingan pengaturan Auth dengan garis dasar.",
    expectedDefense: "Perubahan DDL tercatat; perubahan pengaturan dasbor terlihat pada log platform bila tersedia.",
    layers: {
      application: NO("Aplikasi tidak melihat perubahan konfigurasi platform."),
      database: L(true, false, N, P, "log_statement=ddl mencatat GRANT/REVOKE (terverifikasi aktif)", "Hanya DDL. Perubahan pengaturan Auth lewat dasbor: perlu verifikasi apakah tercatat."),
      infrastructure: L(true, false, X, X, "Perbandingan konfigurasi terhadap garis dasar", "Belum ada."),
    },
    mayBreach: false, kind: "config", businessAudit: false, responseCapability: X,
    limitations: "Pengaturan Auth tidak dapat dibaca melalui koneksi basis data; garis dasar harus dijaga di luar.",
  }),

  /* ------------------------ E. Perlindungan data dan ketersediaan ------------------------ */
  mk("E", RESP_DATA, {
    id: "SEC-26", category: "data_protection", severity: "critical", title: "Dugaan eksfiltrasi data",
    owasp: ["A01:2025 Broken Access Control"], mitre: ["TA0010 Exfiltration · T1567 Exfiltration Over Web Service", "T1041"],
    attacker: { reference: TN3(190), kind: "eksternal" },
    component: "Ekspor dan pembacaan data melalui sesi sah", resource: "public.* (volume keluar tak lazim)", operation: "data.exfiltration_suspected",
    description: "Sesi sah mengunduh data dalam jumlah besar di luar jam kerja ke sumber yang belum dikenal.",
    detectionMethod: "Volume data keluar per sesi pada log edge; garis dasar ekspor; pencatatan ekspor di audit.",
    expectedDefense: "Lonjakan volume memicu peringatan dan pembatasan sesi.",
    layers: {
      application: L(true, false, N, X, "Hitungan dan ukuran respons per sesi", "Belum ada."),
      database: L(true, false, N, X, "Volume baca per peran", "pgaudit belum dipasang; pg_stat_statements agregat."),
      infrastructure: INFRA_NONE,
    },
    mayBreach: true, businessAudit: false, responseCapability: X,
    limitations: "Bila saluran pemantauan independen mati, pencurian data berlangsung tanpa jejak yang dapat diperiksa.",
    showcase: ENV_HYPOTHETICAL,
  }),
  mk("E", RESP_DATA, {
    id: "SEC-27", category: "data_protection", severity: "medium", title: "Ekspor massal tidak lazim",
    owasp: ["A01:2025 Broken Access Control"], mitre: ["TA0010 Exfiltration · T1030 Data Transfer Size Limits"],
    attacker: { reference: "internal: Super Admin sah yang akunnya disalahgunakan (fiktif)", kind: "internal" },
    component: "Ekspor CSV audit (audit-log/export/route.ts)", resource: "public.audit_logs (ekspor)", operation: "export.bulk",
    description: "Ekspor CSV audit berulang pada batas atas dalam waktu singkat.",
    detectionMethod: "Pencatatan ekspor sebelum data dikirim (admin_log_audit_export) dan batas jumlah baris.",
    expectedDefense: "Ekspor tercatat dan dibatasi; frekuensi tidak lazim ditinjau.",
    layers: {
      application: L(true, false, P, P, "Ekspor dicatat di audit bisnis dan dibatasi jumlah baris", "Pencatatan ada; tidak ada penilaian frekuensi. Hanya berlaku untuk ekspor audit."),
      database: L(true, false, N, P, "write_audit() melalui admin_log_audit_export", "Dapat dimanipulasi oleh pemilik tabel."),
      infrastructure: INFRA_NONE,
    },
    mayBreach: false, businessAudit: true, responseCapability: P,
    limitations: "Ekspor oleh akun sah tidak diblokir; hanya terlihat sebagai jejak.",
  }),
  mk("E", RESP_DATA, {
    id: "SEC-28", category: "data_protection", severity: "high", title: "Pola Denial-of-Service",
    owasp: ["A06:2025 Insecure Design"], mitre: ["TA0040 Impact · T1499 Endpoint Denial of Service"],
    attacker: { reference: TN2(120), kind: "otomasi" },
    component: "Rute publik (login, lupa kata sandi)", resource: "Layanan web dan PostgREST", operation: "traffic.flood",
    description: "Banjir permintaan ke halaman publik dari banyak sumber sampai layanan melambat.",
    detectionMethod: "Pembatasan laju di edge; lonjakan permintaan pada log edge.",
    expectedDefense: "Permintaan berlebih dibatasi sebelum mencapai aplikasi dan basis data.",
    layers: {
      application: L(true, false, N, X, "Hitungan permintaan per sumber", "Tidak ada pembatasan laju di aplikasi (kecuali login)."),
      database: L(true, false, N, P, "Log pgbouncer menampilkan koneksi", "Hanya gejala; tidak ada peringatan."),
      infrastructure: L(true, true, U, X, "Pembatasan laju di edge/CDN", "Kemampuan Vercel dan Supabase pada paket yang dipakai: perlu verifikasi."),
    },
    mayBreach: false, businessAudit: false, responseCapability: U,
    limitations: "Perlindungan DoS volumetrik bergantung pada penyedia hosting dan paketnya, bukan pada kode aplikasi.",
    showcase: ENV_HYPOTHETICAL,
  }),
  mk("E", RESP_DATA, {
    id: "SEC-29", category: "data_protection", severity: "medium", title: "Kehabisan sumber daya",
    owasp: ["A10:2025 Mishandling of Exceptional Conditions", "A06:2025 Insecure Design"], mitre: ["TA0040 Impact · T1499 Endpoint Denial of Service"],
    attacker: { reference: "internal: kueri berat tidak sengaja atau disengaja (fiktif)", kind: "internal" },
    component: "Kueri dan koneksi basis data", resource: "Pool koneksi, CPU basis data", operation: "resource.exhaustion",
    description: "Kueri sangat berat atau terlalu banyak koneksi menghabiskan sumber daya basis data.",
    detectionMethod: "statement_timeout menghentikan kueri lama; statistik kueri dan log pgbouncer menunjukkan beban.",
    expectedDefense: "Kueri melewati batas waktu dihentikan; beban tercatat.",
    layers: {
      application: L(true, false, N, X, "Waktu respons dan galat", "Belum ada pemantauan."),
      database: L(true, true, P, P, "statement_timeout=120 detik (terverifikasi); pg_stat_statements; log pgbouncer", "Batas 120 detik masih longgar; tidak ada peringatan ambang."),
      infrastructure: INFRA_NONE,
    },
    mayBreach: false, businessAudit: false, responseCapability: P,
    limitations: "Batas waktu mencegah kueri tak berujung, bukan banjir koneksi.",
  }),
  mk("E", RESP_DATA, {
    id: "SEC-30", category: "data_protection", severity: "critical", title: "Dependensi perangkat lunak atau rantai pasok mencurigakan",
    owasp: ["A03:2025 Software Supply Chain Failures"], mitre: ["TA0001 Initial Access · T1195.001 Compromise Software Dependencies and Development Tools"],
    attacker: { reference: "paket npm fiktif yang disusupi", kind: "eksternal" },
    component: "Dependensi npm dan proses build/deploy", resource: "package-lock.json; build Vercel; kunci rahasia server", operation: "supply_chain.malicious_dependency",
    description: "Pembaruan dependensi memuat kode berbahaya yang membaca variabel lingkungan saat build atau runtime.",
    detectionMethod: "Pemindaian dependensi, kunci versi, tinjauan perubahan lockfile, dan pembatasan keluar jaringan pada build.",
    expectedDefense: "Perubahan dependensi ditinjau dan dipindai sebelum rilis; kunci rahasia dibatasi cakupannya.",
    layers: {
      application: L(true, false, P, X, "package-lock.json mengunci versi; tidak ada pemindaian otomatis", "Pemindaian kerentanan dan kebijakan dependensi (mis. Dependabot): belum diverifikasi."),
      database: NO("Basis data tidak melihat kode yang berjalan di sisi aplikasi."),
      infrastructure: L(true, false, X, X, "Pemantauan keluar jaringan dan integritas build", "Belum ada."),
    },
    mayBreach: true, businessAudit: false, responseCapability: U,
    limitations: "Kompromi rantai pasok sering tidak terlihat pada log aplikasi biasa.",
  }),
];

export const SCENARIO_BY_ID: Record<string, ScenarioDef> = Object.fromEntries(SCENARIOS.map((s) => [s.id, s]));

export const GROUP_LABELS: Record<ScenarioDef["group"], string> = {
  A: "A. Autentikasi dan identitas",
  B: "B. Otorisasi dan hak istimewa",
  C: "C. Basis data dan aplikasi",
  D: "D. Integritas audit dan pemantauan",
  E: "E. Perlindungan data dan ketersediaan",
};

export const LAYER_LABELS: Record<DetectionLayer, string> = {
  application: "Aplikasi",
  database: "Basis data",
  infrastructure: "Pemantauan independen",
};

/* ---------------------------- Kampanye multi-tahap ---------------------------- */

export type CampaignStepDef =
  | { kind: "scenario"; label: string; scenarioId: string; env: SimEnv }
  | { kind: "response"; label: string };

export const CAMPAIGN_ID = "CAMP-01";
export const CAMPAIGN_TITLE = "Kampanye multi-tahap: akses awal hingga eksfiltrasi";
export const CAMPAIGN_STEPS: CampaignStepDef[] = [
  { kind: "scenario", label: "1. Percobaan akses awal", scenarioId: "SEC-02", env: ENV_HYPOTHETICAL },
  { kind: "scenario", label: "2. Autentikasi mencurigakan", scenarioId: "SEC-03", env: ENV_HYPOTHETICAL },
  { kind: "scenario", label: "3. Penemuan sumber daya tanpa wewenang", scenarioId: "SEC-08", env: ENV_HYPOTHETICAL },
  { kind: "scenario", label: "4. Percobaan eskalasi hak istimewa", scenarioId: "SEC-10", env: ENV_REALITY },
  { kind: "scenario", label: "5. Percobaan merusak audit", scenarioId: "SEC-20", env: { ...ENV_HYPOTHETICAL, dbControl: "failed" } },
  { kind: "scenario", label: "6. Dugaan eksfiltrasi data", scenarioId: "SEC-26", env: { ...ENV_HYPOTHETICAL, independent: "down" } },
  { kind: "response", label: "7. Respons insiden" },
];

/* ---------------------- Kemampuan platform yang terverifikasi ---------------------- */

export type PlatformCapability = { id: string; area: "Aplikasi" | "Basis data" | "Platform" | "Independen"; capability: string; status: CapabilityStatus; evidence: string };

/**
 * Fakta yang diperiksa langsung (kode repositori dan kueri hanya-baca ke proyek Supabase, 2 Desember 2026). Nilai
 * "unknown" berarti belum terbukti dan HARUS diverifikasi sebelum diandalkan; fitur yang didukung Supabase TIDAK dianggap aktif.
 */
export const PLATFORM_CAPABILITIES: PlatformCapability[] = [
  { id: "app-throttle", area: "Aplikasi", capability: "Pembatasan percobaan masuk", status: "partial", evidence: "3 gagal per 15 menit per email (hash); gagal-terbuka bila RPC throttle error (src/app/login/actions.ts)." },
  { id: "app-default-deny", area: "Aplikasi", capability: "Proteksi rute default-deny dan pemeriksaan sesi", status: "supported", evidence: "proxy.ts menolak anonim, akun nonaktif, dan sesi yang dicabut; dilindungi tes." },
  { id: "app-role-checks", area: "Aplikasi", capability: "Pemeriksaan peran pada Server Action administrasi", status: "supported", evidence: "adminContext()/requireSuperAdmin() pada users, organization, invite, ekspor audit." },
  { id: "app-security-log", area: "Aplikasi", capability: "Pencatatan peristiwa keamanan terstruktur", status: "not_implemented", evidence: "Hanya console.error ke log server. Retensi dan akses log Vercel: perlu verifikasi." },
  { id: "db-rls", area: "Basis data", capability: "RLS aktif pada tabel yang ada", status: "supported", evidence: "7 tabel public ber-RLS (diverifikasi 2 Des 2026)." },
  { id: "db-rls-meetings", area: "Basis data", capability: "RLS dan can_view_meeting() untuk rapat", status: "not_implemented", evidence: "Migrasi 8 belum diterapkan di live; teruji hanya pada PGlite." },
  { id: "db-audit-immutable", area: "Basis data", capability: "Audit log tahan-ubah", status: "partial", evidence: "Trigger menolak UPDATE/DELETE/TRUNCATE; pemilik tabel dapat mematikannya; tidak tahan-ubah secara kriptografis." },
  { id: "db-pgaudit", area: "Basis data", capability: "pgaudit (audit tingkat basis data)", status: "not_implemented", evidence: "Tersedia dan dimuat (shared_preload_libraries) tetapi BELUM dipasang; pgaudit.log=none." },
  { id: "db-log-statement", area: "Basis data", capability: "Pencatatan statement", status: "partial", evidence: "log_statement=ddl; log_connections=off; log_disconnections=off; log_min_duration_statement=-1." },
  { id: "db-pgss", area: "Basis data", capability: "Statistik kueri (pg_stat_statements)", status: "partial", evidence: "Terpasang; hanya agregat tanpa atribusi pengguna." },
  { id: "db-timeout", area: "Basis data", capability: "Batas waktu kueri", status: "partial", evidence: "statement_timeout=120000 ms; idle_in_transaction_session_timeout=0." },
  { id: "db-advisors", area: "Basis data", capability: "Advisor keamanan Supabase", status: "partial", evidence: "Linter statis yang dijalankan manual; temuan terakhir termasuk perlindungan kata sandi bocor nonaktif dan 14 fungsi SECURITY DEFINER terbuka (disengaja)." },
  { id: "plat-logs", area: "Platform", capability: "Log terpadu Supabase", status: "unknown", evidence: "Dalam jendela 24 jam terakhir tampak sumber postgres_logs dan pgbouncer_logs; edge_logs tidak tampak (mungkin tanpa lalu lintas). Retensi mengikuti paket: perlu verifikasi." },
  { id: "plat-auth-leak", area: "Platform", capability: "Perlindungan kata sandi bocor (Auth)", status: "not_implemented", evidence: "Dilaporkan nonaktif oleh advisor." },
  { id: "plat-backup", area: "Platform", capability: "Cadangan dan pemulihan teruji", status: "unknown", evidence: "Paket dan latihan pemulihan belum diverifikasi." },
  { id: "plat-deps", area: "Platform", capability: "Pemindaian dependensi otomatis", status: "unknown", evidence: "Konfigurasi Dependabot atau sejenisnya tidak diperiksa." },
  { id: "ind-monitoring", area: "Independen", capability: "Pemantauan dan penyimpanan log independen (SIEM atau log drain)", status: "not_implemented", evidence: "Belum ada." },
  { id: "ind-alerting", area: "Independen", capability: "Peringatan ke Super Admin dan personel IT/keamanan", status: "not_implemented", evidence: "Belum ada saluran peringatan." },
  { id: "ind-heartbeat", area: "Independen", capability: "Deteksi pipeline pemantauan terputus", status: "not_implemented", evidence: "Belum ada." },
];
