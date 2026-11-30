/**
 * Data demo yang diperkaya (fiktif, deterministik): orang, struktur organisasi, rapat, notulen, keputusan, tindak lanjut,
 * notifikasi, dan riwayat aktivitas. SEMUA berasal dari satu daftar sumber di file ini dan dimuat lewat buildSeed()
 * ke store demo yang sama (tidak ada penyimpanan kedua, tidak ada array per halaman).
 *
 * Aturan yang dijaga (diuji di tests/unit/demo-seed-integrity.test.ts):
 *  - setiap referensi menunjuk rekaman yang ada; tidak ada ID ganda;
 *  - pimpinan, notulis, pemilik agenda, dan peserta ditugaskan pada unit rapat (aturan keanggotaan unit);
 *  - pembuat rapat adalah role pengelola rapat (PRD 5) pada cakupannya; verifikator tidak sama dengan PIC;
 *  - role pada riwayat aktivitas adalah role SAAT aksi (snapshot), bukan role sekarang.
 *
 * Nama, organisasi, dan angka adalah fiktif. Tanggal mengikuti tanggal simulasi (2026-11-10), bukan jam perangkat.
 */

import type {
  ActionRec,
  ActionStatus,
  ActionUpdateRec,
  AppRole,
  Assignment,
  AuditRec,
  Classification,
  DemoDb,
  MeetingMode,
  MeetingRec,
  MeetingStatus,
  MinuteContentRec,
  MinuteRec,
  MinuteStatus,
  NotificationRec,
  OrgNode,
  ParticipantRec,
  Priority,
  Profile,
} from "@/domain/types";

const T = "+07:00";
const at = (date: string, time: string) => `${date}T${time}:00${T}`;

/* -------------------------------- Orang -------------------------------- */

type P = { id: string; name: string; role: AppRole; node: string; position: string; active?: boolean; invited?: boolean };

/** Pengguna direktori fiktif (tanpa login). Role ditetapkan eksplisit dan tidak diturunkan dari nama. */
export const RICH_PEOPLE: P[] = [
  { id: "usr-01", name: "Hendra Wijaya", role: "kepala_divisi", node: "laz-keuangan", position: "Kepala Divisi" },
  { id: "usr-02", name: "Maya Kusuma", role: "manager", node: "laz-fundraising", position: "Manager" },
  { id: "usr-03", name: "Rina Septiani", role: "notulis", node: "laz-fundraising", position: "Notulis" },
  { id: "usr-04", name: "Andi Prasetyo", role: "pimpinan_rapat", node: "laz-marketing", position: "Koordinator" },
  { id: "usr-05", name: "Putri Anggraini", role: "staff", node: "laz-crm", position: "Staff" },
  { id: "usr-06", name: "Reza Firmansyah", role: "staff", node: "laz-fund-digital", position: "Staff" },
  { id: "usr-07", name: "Lia Handayani", role: "staff", node: "laz-prog-distribusi", position: "Staff" },
  { id: "usr-08", name: "Fajar Nugroho", role: "kepala_divisi", node: "laz-crm", position: "Kepala Divisi" },
  { id: "usr-09", name: "Salman Farisi", role: "direktur_unit", node: "wakaf", position: "Mudir" },
  { id: "usr-10", name: "Nadia Rahmi", role: "notulis", node: "wakaf", position: "Notulis" },
  { id: "usr-11", name: "Bagas Saputra", role: "staff", node: "wakaf", position: "Staff" },
  { id: "usr-12", name: "Citra Lestari", role: "manager", node: "wakaf", position: "Manager" },
  { id: "usr-13", name: "Aisyah Rahma", role: "direktur_unit", node: "tkq", position: "Mudir" },
  { id: "usr-14", name: "Dimas Arifin", role: "staff", node: "tkq", position: "Staff" },
  { id: "usr-15", name: "Hanif Zulkarnain", role: "direktur_unit", node: "rtq", position: "Mudir" },
  { id: "usr-16", name: "Siska Maharani", role: "notulis", node: "rtq", position: "Notulis" },
  { id: "usr-17", name: "Ridwan Hakim", role: "direktur_unit", node: "masjid", position: "Mudir" },
  { id: "usr-18", name: "Tomi Ardiansyah", role: "staff", node: "masjid", position: "Staff" },
  { id: "usr-19", name: "Gilang Permana", role: "staff", node: "laz-marketing", position: "Staff", active: false },
  { id: "usr-20", name: "Wulan Sari", role: "staff", node: "laz-marketing", position: "Staff", invited: true },
  { id: "usr-21", name: "Kartika Dewi", role: "pimpinan_rapat", node: "wakaf", position: "Koordinator" },
];

/** Divisi (tingkat di bawah departemen) agar hierarki Unit > Departemen > Divisi dapat dicoba. */
export const RICH_ORG: OrgNode[] = [
  { id: "laz-fund-digital", parentId: "laz-fundraising", kind: "divisi", name: "Fundraising Digital", code: null, isActive: true, sortOrder: 1 },
  { id: "laz-prog-distribusi", parentId: "laz-program", kind: "divisi", name: "Pendistribusian", code: null, isActive: true, sortOrder: 1 },
];

const SEED = "2026-11-01T08:00:00+07:00";
const positionId = (name: string) => `pos-${name.toLowerCase().replace(/\s+/g, "-")}`;

export function richProfiles(): Profile[] {
  return RICH_PEOPLE.map((p, index): Profile => ({
    id: p.id,
    fullName: p.name,
    employeeNo: `YP-${String(200 + index + 1)}`,
    role: p.role,
    isActive: p.active !== false,
    accountStatus: p.invited ? "diundang" : "aktif",
    createdAt: SEED,
    updatedAt: SEED,
  }));
}

export function richAssignments(): Assignment[] {
  return RICH_PEOPLE.map((p, index): Assignment => ({ id: `asg-${String(200 + index + 1)}`, userId: p.id, orgNodeId: p.node, positionId: positionId(p.position) }));
}

/* ------------------------------ Rapat (sumber) ------------------------------ */

const D = "demo-direktur";
const M = "demo-manager";
const KD = "demo-kepala-divisi";
const N = "demo-notulis";
const S = "demo-staff";
const PM = "demo-pimpinan";

type Att = "Hadir" | "Online" | "Terlambat" | "Izin" | "Sakit" | "Tidak hadir" | "Belum konfirmasi";
type Dec = { t: string; b: string; a?: boolean };
type Act = { dec: number; pic: string; ver: string; deadline: string; pr: Priority; st: ActionStatus; pg: number; res: string; sup?: string[]; done?: string; ups: [string, string, string, ActionStatus, number, string?, string?, string?][] };
type Min = { st: MinuteStatus; by: string; submitted?: string; decided?: string; decider?: string; note?: string; notes: string[]; concl: string; obs: string; rec: string; decs: Dec[] };
type Mt = {
  id: string; title: string; type: string; node: string; cls: Classification; st: MeetingStatus; date: string; start: string; end: string | null;
  mode: MeetingMode; loc: string; url?: string; leader: string; notetaker: string | null; by: string; created: string; purpose: string;
  parts: [string, Att, string?][]; agenda: [string, string, number | null][]; cancel?: string; minute?: Min; actions?: Act[];
};

const MEETINGS: Mt[] = [
  {
    id: "mtg-201", title: "Rapat Pimpinan Bulanan LAZ - September", type: "rutin", node: "laz", cls: "internal", st: "selesai", date: "2026-09-14", start: "09:00", end: "11:00", mode: "luring", loc: "Ruang Rapat Utama LAZ",
    leader: PM, notetaker: N, by: D, created: "2026-09-07T10:00", purpose: "Mengevaluasi capaian penghimpunan Agustus dan menetapkan target Oktober.",
    parts: [[D, "Hadir"], [PM, "Hadir"], [N, "Hadir"], ["u2", "Hadir"], ["u3", "Hadir"], ["u4", "Izin", "Mendampingi donatur korporasi"], [M, "Hadir"], [KD, "Hadir"]],
    agenda: [["Capaian penghimpunan Agustus", "u3", 30], ["Rencana program Oktober", M, 45]],
    minute: {
      st: "disetujui", by: N, submitted: "2026-09-15T09:00", decided: "2026-09-15T14:00", decider: PM,
      notes: ["Penghimpunan Agustus mencapai Rp 1,05 miliar atau 95% dari target. Penurunan terjadi pada kanal tatap muka akibat cuaca.", "Program Oktober difokuskan pada bantuan pangan dan beasiswa. Anggaran program disepakati naik 8% dibanding September."],
      concl: "Kinerja Agustus mendekati target; fokus Oktober pada kanal digital dan program pangan.", obs: "Kanal tatap muka melambat; data donatur belum terintegrasi penuh.", rec: "Perkuat kampanye digital dan rapikan basis data donatur.",
      decs: [{ t: "Target penghimpunan Oktober ditetapkan Rp 1,2 miliar.", b: "Capaian Agustus 95% dan tren digital naik.", a: true }, { t: "Laporan keuangan bulanan disampaikan paling lambat tanggal 5 setiap bulan.", b: "Kebutuhan evaluasi tepat waktu.", a: false }],
    },
    actions: [{ dec: 0, pic: KD, ver: D, deadline: "2026-10-05", pr: "tinggi", st: "selesai", pg: 100, res: "Rencana kampanye Oktober disetujui dan berjalan.", sup: ["u5"], done: "2026-10-03", ups: [["2026-09-16T09:00", KD, "Progres diperbarui", "berjalan", 30, "Draf rencana kampanye disusun."], ["2026-10-02T15:00", KD, "Mengajukan verifikasi", "menunggu_verifikasi", 100, "Rencana kampanye final.", undefined, "Dokumen: rencana-kampanye-okt.pdf"], ["2026-10-03T10:00", D, "Diverifikasi selesai", "selesai", 100, "Sesuai target dan jadwal."]] }],
  },
  {
    id: "mtg-202", title: "Evaluasi Kampanye Ramadan Dini", type: "evaluasi", node: "laz-fundraising", cls: "internal", st: "selesai", date: "2026-09-28", start: "13:00", end: "15:00", mode: "hibrida", loc: "Ruang Fundraising", url: "https://meet.example.com/yp-fundraising",
    leader: "usr-02", notetaker: "usr-03", by: "usr-02", created: "2026-09-21T09:30", purpose: "Menilai hasil uji coba kampanye Ramadan dini dan menentukan perbaikan materi.",
    parts: [["usr-02", "Hadir"], ["usr-03", "Hadir"], [KD, "Hadir"], ["u5", "Online"], ["usr-06", "Hadir"], [D, "Terlambat"]],
    agenda: [["Hasil uji coba kampanye", KD, 40], ["Perbaikan materi dan kanal", "usr-06", 40]],
    minute: {
      st: "disetujui", by: "usr-03", submitted: "2026-09-29T10:00", decided: "2026-09-29T16:00", decider: "usr-02",
      notes: ["Konversi iklan berbayar 2,4%, di atas rata-rata 1,8%. Materi cerita penerima manfaat paling efektif.", "Disepakati menambah dua materi video pendek dan menguji halaman donasi yang lebih ringkas."],
      concl: "Kampanye layak diperluas dengan penyesuaian materi dan halaman donasi.", obs: "Halaman donasi lambat dibuka di perangkat lama.", rec: "Optimalkan halaman donasi sebelum kampanye penuh.",
      decs: [{ t: "Halaman donasi dioptimalkan sebelum kampanye penuh.", b: "Kecepatan buka memengaruhi konversi.", a: true }, { t: "Dua materi video pendek ditambahkan ke kampanye.", b: "Materi cerita paling efektif.", a: true }],
    },
    actions: [
      { dec: 0, pic: "usr-06", ver: KD, deadline: "2026-10-15", pr: "tinggi", st: "selesai", pg: 100, res: "Waktu muat halaman di bawah 3 detik.", done: "2026-10-14", ups: [["2026-09-30T09:00", "usr-06", "Progres diperbarui", "berjalan", 40, "Audit kecepatan halaman selesai."], ["2026-10-13T16:00", "usr-06", "Mengajukan verifikasi", "menunggu_verifikasi", 100, "Optimasi selesai.", undefined, "Laporan uji kecepatan: 2,6 detik"], ["2026-10-14T11:00", KD, "Diverifikasi selesai", "selesai", 100, "Hasil uji sesuai target."]] },
      { dec: 1, pic: "u5", ver: "usr-02", deadline: "2026-10-20", pr: "normal", st: "selesai", pg: 100, res: "Dua video 30 detik siap tayang.", done: "2026-10-22", ups: [["2026-10-10T10:00", "u5", "Progres diperbarui", "berjalan", 50, "Naskah dua video disetujui."], ["2026-10-21T17:00", "u5", "Mengajukan verifikasi", "menunggu_verifikasi", 100, "Video selesai diedit.", "Pengambilan gambar tertunda hujan.", "Tautan: drive/video-ramadan-1"], ["2026-10-22T09:00", "usr-02", "Diverifikasi selesai", "selesai", 100, "Disetujui, terlambat dua hari."]] },
    ],
  },
  {
    id: "mtg-203", title: "Koordinasi Penyaluran Bantuan Pangan", type: "koordinasi", node: "laz-program", cls: "internal", st: "selesai", date: "2026-10-06", start: "10:00", end: "12:00", mode: "luring", loc: "Ruang Program",
    leader: PM, notetaker: N, by: M, created: "2026-09-30T08:30", purpose: "Menyusun jadwal dan pembagian tugas penyaluran bantuan pangan Oktober.",
    parts: [[M, "Hadir"], [PM, "Hadir"], [N, "Hadir"], [S, "Hadir"], ["usr-07", "Hadir"], ["u2", "Sakit"], [D, "Hadir"]],
    agenda: [["Data penerima manfaat", S, 30], ["Jadwal dan logistik penyaluran", "usr-07", 60]],
    minute: {
      st: "disetujui", by: N, submitted: "2026-10-07T09:30", decided: "2026-10-07T15:00", decider: PM,
      notes: ["Terdata 480 keluarga penerima di tiga kecamatan. Verifikasi lapangan tersisa 60 keluarga.", "Penyaluran dibagi dua gelombang. Mitra gudang menyediakan 6 ton beras dan kendaraan distribusi."],
      concl: "Penyaluran dua gelombang disetujui, dengan verifikasi data diselesaikan sebelum gelombang kedua.", obs: "Dua kelurahan sulit dijangkau saat hujan.", rec: "Siapkan jalur alternatif dan relawan cadangan.",
      decs: [{ t: "Verifikasi 60 keluarga tersisa diselesaikan sebelum gelombang kedua.", b: "Data harus valid sebelum penyaluran.", a: true }, { t: "Penyaluran dilakukan dalam dua gelombang (14 dan 28 Oktober).", b: "Kapasitas gudang dan kendaraan.", a: true }, { t: "Laporan penyaluran dibuat per kecamatan.", b: "Memudahkan pemantauan.", a: false }],
    },
    actions: [
      { dec: 0, pic: S, ver: M, deadline: "2026-10-12", pr: "tinggi", st: "selesai", pg: 100, res: "Seluruh 480 keluarga terverifikasi.", done: "2026-10-12", ups: [["2026-10-08T09:00", S, "Progres diperbarui", "berjalan", 50, "30 keluarga terverifikasi."], ["2026-10-11T18:00", S, "Mengajukan verifikasi", "menunggu_verifikasi", 100, "Seluruh data terverifikasi.", undefined, "Daftar terverifikasi: verifikasi-480.xlsx"], ["2026-10-12T10:00", M, "Diverifikasi selesai", "selesai", 100, "Data lengkap."]] },
      { dec: 1, pic: "usr-07", ver: M, deadline: "2026-10-28", pr: "mendesak", st: "selesai", pg: 100, res: "Dua gelombang penyaluran terlaksana.", done: "2026-10-28", ups: [["2026-10-14T16:00", "usr-07", "Progres diperbarui", "berjalan", 55, "Gelombang pertama selesai, 260 keluarga."], ["2026-10-28T17:00", "usr-07", "Mengajukan verifikasi", "menunggu_verifikasi", 100, "Gelombang kedua selesai.", "Dua kelurahan terlambat karena hujan.", "Berita acara serah terima"], ["2026-10-28T20:00", M, "Diverifikasi selesai", "selesai", 100, "Terlaksana sesuai jadwal."]] },
    ],
  },
  {
    id: "mtg-204", title: "Evaluasi Anggaran Triwulan III", type: "evaluasi", node: "laz-keuangan", cls: "internal", st: "selesai", date: "2026-11-04", start: "14:00", end: "16:00", mode: "luring", loc: "Ruang Keuangan",
    leader: "usr-01", notetaker: N, by: "usr-01", created: "2026-10-06T11:00", purpose: "Meninjau realisasi anggaran Triwulan III dan menyiapkan usulan Triwulan IV.",
    parts: [["usr-01", "Hadir"], [N, "Hadir"], ["u3", "Hadir"], [D, "Hadir"], [M, "Online"]],
    agenda: [["Realisasi anggaran Triwulan III", "u3", 45], ["Usulan penyesuaian Triwulan IV", "usr-01", 45]],
    minute: {
      st: "draft", by: N, notes: ["Realisasi anggaran program 87% dan operasional 92%.", "Usulan penyesuaian Triwulan IV masih dikonsolidasikan."],
      concl: "", obs: "", rec: "", decs: [{ t: "Usulan Triwulan IV diajukan setelah konsolidasi data.", b: "Menunggu data realisasi akhir Oktober.", a: false }],
    },
  },
  {
    id: "mtg-205", title: "Rapat Rutin Nazhir Wakaf", type: "rutin", node: "wakaf", cls: "umum", st: "selesai", date: "2026-10-20", start: "08:30", end: "10:00", mode: "luring", loc: "Kantor Badan Wakaf",
    leader: "usr-09", notetaker: "usr-10", by: "usr-09", created: "2026-10-13T09:00", purpose: "Memantau pengelolaan aset wakaf dan rencana sertifikasi tanah.",
    parts: [["usr-09", "Hadir"], ["usr-10", "Hadir"], ["usr-12", "Hadir"], ["usr-11", "Tidak hadir", "Tidak ada kabar"], ["u7", "Hadir"]],
    agenda: [["Status sertifikasi tanah wakaf", "usr-12", 45], ["Pemanfaatan lahan produktif", "u7", 45]],
    minute: {
      st: "ditolak", by: "usr-10", submitted: "2026-10-21T10:00", decided: "2026-10-22T09:00", decider: "usr-09", note: "Isi notulen tidak mencerminkan pembahasan; susun ulang dari catatan rapat.",
      notes: ["Pembahasan sertifikasi dan lahan produktif.", "Pembahasan berlanjut."], concl: "Dilanjutkan.", obs: "-", rec: "-", decs: [{ t: "Pembahasan dilanjutkan pada rapat berikutnya.", b: "Belum ada kesimpulan.", a: false }],
    },
  },
  {
    id: "mtg-206", title: "Koordinasi Penerimaan Santri Baru TKQ", type: "koordinasi", node: "tkq", cls: "internal", st: "selesai", date: "2026-11-05", start: "09:00", end: "11:00", mode: "luring", loc: "Aula TKQ",
    leader: "usr-13", notetaker: "usr-14", by: "usr-13", created: "2026-10-15T08:00", purpose: "Menyiapkan jadwal seleksi dan kuota santri baru.",
    parts: [["usr-13", "Hadir"], ["usr-14", "Hadir"], ["u8", "Hadir"]],
    agenda: [["Kuota dan jadwal seleksi", "u8", 60], ["Kebutuhan perlengkapan kelas", "usr-14", 30]],
    minute: {
      st: "revisi", by: "usr-14", submitted: "2026-11-06T09:00", decided: "2026-11-06T14:00", decider: "usr-13", note: "Lengkapi daftar keputusan dan penanggung jawab.",
      notes: ["Kuota santri baru ditetapkan 40 anak dengan dua gelombang seleksi.", "Perlengkapan kelas yang kurang: 20 kursi dan 4 rak buku."],
      concl: "Seleksi dibuka dua gelombang.", obs: "Anggaran perlengkapan belum disetujui.", rec: "Ajukan anggaran perlengkapan.", decs: [{ t: "Seleksi dibuka dalam dua gelombang dengan kuota 40 anak.", b: "Kapasitas kelas.", a: false }],
    },
  },
  {
    id: "mtg-207", title: "Evaluasi Capaian Hafalan Semester Ganjil", type: "evaluasi", node: "rtq", cls: "internal", st: "selesai", date: "2026-10-27", start: "15:00", end: "17:00", mode: "luring", loc: "Ruang Guru RTQ",
    leader: "usr-15", notetaker: "usr-16", by: "usr-15", created: "2026-10-20T10:00", purpose: "Menilai capaian hafalan santri dan menentukan program penguatan.",
    parts: [["usr-15", "Hadir"], ["usr-16", "Hadir"], ["u9", "Hadir"]],
    agenda: [["Capaian hafalan per kelas", "u9", 60], ["Program penguatan semester genap", "usr-15", 45]],
    minute: {
      st: "menunggu_review", by: "usr-16", submitted: "2026-10-28T11:00",
      notes: ["Rata-rata capaian 78% dari target. Kelas 3 tertinggal pada juz 29.", "Program penguatan berupa halaqah tambahan dua kali sepekan untuk kelas tertinggal."],
      concl: "Capaian cukup baik; kelas 3 membutuhkan penguatan.", obs: "Jam halaqah bentrok dengan kegiatan sekolah.", rec: "Atur ulang jadwal halaqah.",
      decs: [{ t: "Halaqah tambahan dua kali sepekan untuk kelas 3.", b: "Capaian kelas 3 di bawah target.", a: true }],
    },
    actions: [{ dec: 0, pic: "u9", ver: "usr-15", deadline: "2026-11-06", pr: "normal", st: "berjalan", pg: 40, res: "Jadwal halaqah tambahan berjalan.", ups: [["2026-10-29T10:00", "u9", "Progres diperbarui", "berjalan", 40, "Jadwal halaqah dirancang, menunggu persetujuan wali kelas.", "Belum ada keputusan jam kosong."]] }],
  },
  {
    id: "mtg-208", title: "Koordinasi Kegiatan Maulid Nabi", type: "koordinasi", node: "masjid", cls: "umum", st: "selesai", date: "2026-11-02", start: "19:30", end: "21:00", mode: "hibrida", loc: "Masjid Pusat", url: "https://meet.example.com/yp-maulid",
    leader: "usr-17", notetaker: "usr-18", by: "usr-17", created: "2026-10-23T13:00", purpose: "Menyusun susunan acara dan kepanitiaan Maulid Nabi.",
    parts: [["usr-17", "Hadir"], ["usr-18", "Hadir"], ["u10", "Hadir"]],
    agenda: [["Susunan acara", "u10", 40], ["Kepanitiaan dan anggaran", "usr-17", 40]],
    minute: {
      st: "disetujui", by: "usr-18", submitted: "2026-11-03T08:00", decided: "2026-11-03T13:00", decider: "usr-17",
      notes: ["Acara dibagi tiga sesi: tilawah, tausiyah, dan santunan anak yatim.", "Kepanitiaan melibatkan 15 relawan; anggaran Rp 18 juta bersumber dari kas masjid dan donasi jamaah."],
      concl: "Susunan acara dan panitia disepakati.", obs: "Konsumsi belum ada penyedia.", rec: "Tetapkan penyedia konsumsi minggu ini.",
      decs: [{ t: "Penyedia konsumsi ditetapkan sebelum 8 November.", b: "Persiapan acara 24 November.", a: true }],
    },
    actions: [{ dec: 0, pic: "usr-18", ver: "usr-17", deadline: "2026-11-08", pr: "normal", st: "belum_dimulai", pg: 0, res: "Penyedia konsumsi terpilih dan kontrak singkat ditandatangani.", ups: [] }],
  },
  {
    id: "mtg-209", title: "Evaluasi Layanan Donatur", type: "evaluasi", node: "laz-crm", cls: "internal", st: "selesai", date: "2026-11-03", start: "10:00", end: "11:30", mode: "luring", loc: "Ruang CRM",
    leader: PM, notetaker: N, by: "usr-08", created: "2026-10-27T09:00", purpose: "Mengevaluasi waktu respons dan kepuasan donatur.",
    parts: [["usr-08", "Hadir"], [PM, "Hadir"], [N, "Hadir"], ["u4", "Hadir"], ["usr-05", "Hadir"], [D, "Izin", "Dinas luar kota"]],
    agenda: [["Waktu respons layanan", "usr-05", 40], ["Survei kepuasan donatur", "u4", 40]],
    minute: {
      st: "menunggu_review", by: N, submitted: "2026-11-04T10:00",
      notes: ["Rata-rata waktu respons 6 jam, di atas target 4 jam. Keluhan terbanyak soal bukti donasi.", "Survei kepuasan 86%. Donatur menginginkan laporan penyaluran lebih rutin."],
      concl: "Layanan baik, waktu respons perlu dipercepat.", obs: "Bukti donasi dikirim manual.", rec: "Otomatiskan pengiriman bukti donasi.",
      decs: [{ t: "Pengiriman bukti donasi diotomatiskan dalam dua minggu.", b: "Keluhan donatur terbanyak.", a: true }, { t: "Laporan penyaluran dikirim ke donatur setiap bulan.", b: "Hasil survei kepuasan.", a: true }],
    },
    actions: [
      { dec: 0, pic: "usr-05", ver: "usr-08", deadline: "2026-11-17", pr: "tinggi", st: "menunggu_verifikasi", pg: 100, res: "Bukti donasi terkirim otomatis maksimal 15 menit.", ups: [["2026-11-05T11:00", "usr-05", "Progres diperbarui", "berjalan", 30, "Template bukti donasi disusun."], ["2026-11-09T16:00", "usr-05", "Mengajukan verifikasi", "menunggu_verifikasi", 100, "Pengiriman otomatis aktif di lingkungan uji.", undefined, "Tangkapan layar uji: bukti-donasi-otomatis.png"]] },
      { dec: 1, pic: "u4", ver: PM, deadline: "2026-11-30", pr: "normal", st: "dibatalkan", pg: 0, res: "Format laporan bulanan disetujui dan terjadwal.", ups: [["2026-11-07T10:00", PM, "Dibatalkan", "dibatalkan", 0, "Dibatalkan: digabung dengan laporan bulanan yang sudah ada."]] },
    ],
  },
  {
    id: "mtg-210", title: "Rapat Khusus Kampanye Akhir Tahun", type: "khusus", node: "laz-marketing", cls: "internal", st: "dibatalkan", date: "2026-11-05", start: "13:00", end: "15:00", mode: "luring", loc: "Ruang Marketing",
    leader: "usr-04", notetaker: null, by: D, created: "2026-10-29T10:00", purpose: "Menetapkan konsep kampanye akhir tahun.", cancel: "Konsep dibahas bersama Fundraising pada rapat 3 Desember.",
    parts: [["usr-04", "Belum konfirmasi"], ["u5", "Belum konfirmasi"], [D, "Belum konfirmasi"]],
    agenda: [["Konsep kampanye akhir tahun", "usr-04", 90]],
  },
  {
    id: "mtg-211", title: "Evaluasi Program Beasiswa", type: "evaluasi", node: "laz-program", cls: "internal", st: "selesai", date: "2026-11-06", start: "09:00", end: "10:30", mode: "luring", loc: "Ruang Program",
    leader: M, notetaker: N, by: M, created: "2026-10-30T09:00", purpose: "Mengevaluasi penyaluran beasiswa semester ini.",
    parts: [[M, "Hadir"], [N, "Hadir"], [S, "Hadir"], ["usr-07", "Hadir"], [PM, "Online"]],
    agenda: [["Realisasi beasiswa semester ini", S, 40], ["Rencana penerima semester depan", M, 40]],
    minute: {
      st: "disetujui", by: N, submitted: "2026-11-07T09:00", decided: "2026-11-07T15:00", decider: M,
      notes: ["Beasiswa tersalurkan kepada 62 siswa dengan serapan anggaran 94%. Dua siswa mengundurkan diri karena pindah domisili.", "Penerima semester depan akan diseleksi ulang dengan survei kondisi keluarga agar tepat sasaran."],
      concl: "Program berjalan baik; seleksi semester depan diperketat dengan survei lapangan.", obs: "Data kondisi keluarga sebagian sudah usang.", rec: "Perbarui data keluarga penerima sebelum seleksi.",
      decs: [{ t: "Penerima beasiswa semester depan diseleksi ulang melalui survei kondisi keluarga.", b: "Data lama belum mencerminkan kondisi terkini.", a: true }, { t: "Laporan pertanggungjawaban beasiswa disusun sebelum akhir November.", b: "Kewajiban pelaporan kepada pimpinan unit.", a: true }],
    },
    actions: [
      { dec: 0, pic: S, ver: M, deadline: "2026-11-12", pr: "tinggi", st: "selesai", pg: 100, res: "Instrumen survei dan jadwal kunjungan siap.", done: "2026-11-09", ups: [["2026-11-08T10:00", S, "Progres diperbarui", "berjalan", 50, "Instrumen survei disusun."], ["2026-11-09T14:00", S, "Mengajukan verifikasi", "menunggu_verifikasi", 100, "Instrumen dan jadwal kunjungan selesai.", undefined, "Dokumen: instrumen-survei-beasiswa.pdf"], ["2026-11-09T16:00", M, "Diverifikasi selesai", "selesai", 100, "Sesuai kebutuhan."]] },
      { dec: 1, pic: "usr-07", ver: M, deadline: "2026-11-27", pr: "normal", st: "berjalan", pg: 20, res: "Laporan pertanggungjawaban beasiswa disetujui pimpinan unit.", ups: [["2026-11-09T11:00", "usr-07", "Progres diperbarui", "berjalan", 20, "Kerangka laporan disusun."]] },
    ],
  },
  {
    id: "mtg-221", title: "Evaluasi Materi Kampanye", type: "evaluasi", node: "laz-marketing", cls: "internal", st: "selesai", date: "2026-11-09", start: "14:00", end: "15:30", mode: "luring", loc: "Ruang Marketing",
    leader: "usr-04", notetaker: N, by: D, created: "2026-11-02T10:00", purpose: "Menilai materi kampanye yang sedang berjalan; notulen belum disusun.",
    parts: [["usr-04", "Hadir"], [N, "Hadir"], [D, "Hadir"], ["u5", "Hadir"]],
    agenda: [["Performa materi kampanye", "usr-04", 45], ["Usulan penyesuaian materi", "u5", 30]],
  },
  {
    id: "mtg-212", title: "Briefing Mingguan Fundraising", type: "rutin", node: "laz-fundraising", cls: "internal", st: "berlangsung", date: "2026-11-10", start: "08:00", end: "09:30", mode: "luring", loc: "Ruang Fundraising",
    leader: KD, notetaker: "usr-03", by: KD, created: "2026-11-03T16:00", purpose: "Menyamakan target dan prioritas pekan ini.",
    parts: [[KD, "Hadir"], ["usr-03", "Hadir"], ["usr-02", "Hadir"], ["u5", "Terlambat"], ["usr-06", "Hadir"]],
    agenda: [["Capaian pekan lalu", "usr-02", 20], ["Prioritas pekan ini", KD, 25]],
  },
  {
    id: "mtg-213", title: "Penyusunan Anggaran Tahun 2027", type: "keputusan", node: "laz-keuangan", cls: "internal", st: "dijadwalkan", date: "2026-11-10", start: "13:00", end: null, mode: "luring", loc: "Ruang Keuangan",
    leader: "usr-01", notetaker: N, by: "usr-01", created: "2026-11-02T10:00", purpose: "Menetapkan kerangka anggaran 2027. Rapat berlangsung sampai pembahasan selesai.",
    parts: [["usr-01", "Hadir"], [N, "Hadir"], ["u3", "Hadir"], [D, "Hadir"], [M, "Belum konfirmasi"], [KD, "Belum konfirmasi"]],
    agenda: [["Asumsi penghimpunan 2027", "u3", 60], ["Pagu anggaran program", "usr-01", 60], ["Pagu anggaran operasional", D, 45]],
  },
  {
    id: "mtg-214", title: "Koordinasi Distribusi Pekan Ini", type: "koordinasi", node: "laz-program", cls: "internal", st: "dijadwalkan", date: "2026-11-10", start: "15:30", end: "16:30", mode: "daring", loc: "", url: "https://meet.example.com/yp-distribusi",
    leader: M, notetaker: N, by: M, created: "2026-11-06T15:00", purpose: "Menyelaraskan jadwal distribusi dan kebutuhan relawan pekan ini.",
    parts: [[M, "Hadir"], [N, "Hadir"], [S, "Hadir"], ["usr-07", "Belum konfirmasi"]],
    agenda: [["Jadwal distribusi pekan ini", "usr-07", 30], ["Kebutuhan relawan", S, 20]],
  },
  {
    id: "mtg-215", title: "Koordinasi Program Wakaf Produktif", type: "koordinasi", node: "wakaf", cls: "internal", st: "dijadwalkan", date: "2026-11-12", start: "09:00", end: "11:00", mode: "luring", loc: "Kantor Badan Wakaf",
    leader: "usr-21", notetaker: "usr-10", by: "usr-09", created: "2026-11-05T10:00", purpose: "Menentukan rencana pemanfaatan lahan wakaf produktif.",
    parts: [["usr-21", "Hadir"], ["usr-10", "Hadir"], ["usr-12", "Belum konfirmasi"], ["usr-09", "Hadir"], ["u7", "Belum konfirmasi"]],
    agenda: [["Hasil kajian kelayakan lahan", "usr-12", 45], ["Kemitraan pengelolaan", "usr-09", 45]],
  },
  {
    id: "mtg-216", title: "Rapat Pimpinan Bulanan LAZ - November", type: "rutin", node: "laz", cls: "umum", st: "dijadwalkan", date: "2026-11-17", start: "09:00", end: null, mode: "luring", loc: "Ruang Rapat Utama LAZ",
    leader: PM, notetaker: N, by: D, created: "2026-11-08T09:00", purpose: "Evaluasi bulanan dan arahan Desember. Selesai sesuai pembahasan.",
    parts: [[D, "Hadir"], [PM, "Hadir"], [N, "Hadir"], ["u2", "Belum konfirmasi"], ["u3", "Belum konfirmasi"], [M, "Hadir"], [KD, "Belum konfirmasi"], ["u4", "Belum konfirmasi"]],
    agenda: [["Capaian Oktober", "u3", 40], ["Tindak lanjut keputusan bulan lalu", M, 40], ["Arahan Desember", D, 30]],
  },
  {
    id: "mtg-217", title: "Persiapan Wisuda Tahfidz", type: "khusus", node: "rtq", cls: "umum", st: "dijadwalkan", date: "2026-11-19", start: "10:00", end: "12:00", mode: "luring", loc: "Aula RTQ",
    leader: "usr-15", notetaker: "usr-16", by: "usr-15", created: "2026-11-09T10:00", purpose: "Menyiapkan acara wisuda tahfidz santri.",
    parts: [["usr-15", "Hadir"], ["usr-16", "Belum konfirmasi"], ["u9", "Belum konfirmasi"]],
    agenda: [["Susunan acara wisuda", "u9", 60], ["Undangan dan konsumsi", "usr-16", 40]],
  },
  {
    id: "mtg-218", title: "Evaluasi Kegiatan Maulid Nabi", type: "evaluasi", node: "masjid", cls: "umum", st: "dijadwalkan", date: "2026-11-24", start: "19:30", end: "21:00", mode: "hibrida", loc: "Masjid Pusat", url: "https://meet.example.com/yp-maulid-eval",
    leader: "usr-17", notetaker: "usr-18", by: "usr-17", created: "2026-11-09T14:00", purpose: "Mengevaluasi pelaksanaan Maulid Nabi.",
    parts: [["usr-17", "Hadir"], ["usr-18", "Belum konfirmasi"], ["u10", "Belum konfirmasi"]],
    agenda: [["Evaluasi pelaksanaan acara", "u10", 45], ["Laporan keuangan kepanitiaan", "usr-17", 30]],
  },
  {
    id: "mtg-219", title: "Kick-off Kampanye Akhir Tahun", type: "koordinasi", node: "laz-fundraising", cls: "internal", st: "dijadwalkan", date: "2026-12-03", start: "09:00", end: "12:00", mode: "hibrida", loc: "Ruang Fundraising", url: "https://meet.example.com/yp-kickoff",
    leader: "usr-02", notetaker: "usr-03", by: "usr-02", created: "2026-11-09T11:00", purpose: "Memulai kampanye akhir tahun bersama Marketing dan CRM.",
    parts: [["usr-02", "Hadir"], ["usr-03", "Belum konfirmasi"], [KD, "Hadir"], ["u5", "Belum konfirmasi"], ["usr-06", "Belum konfirmasi"], ["usr-04", "Belum konfirmasi"]],
    agenda: [["Konsep dan pesan kampanye", "usr-04", 60], ["Pembagian tugas tim", "usr-02", 60]],
  },
  {
    id: "mtg-220", title: "Evaluasi Tahunan LAZ", type: "evaluasi", node: "laz", cls: "internal", st: "dijadwalkan", date: "2026-12-10", start: "08:00", end: null, mode: "luring", loc: "Aula LAZ",
    leader: PM, notetaker: N, by: D, created: "2026-11-09T15:00", purpose: "Evaluasi kinerja tahunan; berlangsung sampai seluruh agenda selesai.",
    parts: [[D, "Hadir"], [PM, "Hadir"], [N, "Hadir"], [M, "Belum konfirmasi"], [KD, "Belum konfirmasi"], ["usr-01", "Belum konfirmasi"], ["usr-08", "Belum konfirmasi"]],
    agenda: [["Capaian tahunan per departemen", D, 90], ["Rekomendasi tahun depan", PM, 60]],
  },
];

/* --------------------------- Role pada waktu tertentu --------------------------- */

/** Role snapshot: Hendra Wijaya berrole manager sampai 15 Okt 2026, lalu diubah menjadi kepala_divisi oleh Super Admin. */
const ROLE_HISTORY: Record<string, { until: string; role: AppRole }[]> = { "usr-01": [{ until: "2026-10-15T09:00", role: "manager" }] };

export function roleAt(profiles: readonly Profile[], userId: string, when: string): AppRole | null {
  const earlier = ROLE_HISTORY[userId]?.find((h) => when < h.until);

  return earlier?.role ?? profiles.find((p) => p.id === userId)?.role ?? null;
}

/* ------------------------------ Pembangun rekaman ------------------------------ */

export type RichRecords = {
  meetings: MeetingRec[];
  participants: ParticipantRec[];
  agendas: DemoDb["agendas"];
  accessGrants: DemoDb["accessGrants"];
  meetingChanges: DemoDb["meetingChanges"];
  minutes: MinuteRec[];
  minuteVersions: DemoDb["minuteVersions"];
  minuteEvents: DemoDb["minuteEvents"];
  actions: ActionRec[];
  actionUpdates: ActionUpdateRec[];
  notifications: NotificationRec[];
  audit: AuditRec[];
};

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];

export function buildRichRecords(ctx: {
  profiles: readonly Profile[];
  orgNodes: readonly OrgNode[];
  labelOf: (userId: string) => string;
  existingNumbers: readonly string[];
}): RichRecords {
  const { profiles, orgNodes } = ctx;
  const nameOf = (id: string) => profiles.find((p) => p.id === id)?.fullName ?? id;
  const unitOf = (nodeId: string): OrgNode => {
    let node = orgNodes.find((n) => n.id === nodeId)!;

    while (node.kind !== "unit" && node.parentId) node = orgNodes.find((n) => n.id === node.parentId)!;

    return node;
  };
  const deptCodeOf = (nodeId: string): string | null => {
    let node: OrgNode | undefined = orgNodes.find((n) => n.id === nodeId);

    while (node && node.kind !== "departemen") node = node.parentId ? orgNodes.find((n) => n.id === node!.parentId) : undefined;

    return node?.code ?? null;
  };

  const seq: Record<string, number> = {};

  for (const number of ctx.existingNumbers) {
    const m = number.match(/^YP\/([^/]+)\/[^/]+\/(\d+)\/[^/]+\/2026$/);

    if (m) seq[m[1]] = Math.max(seq[m[1]] ?? 0, Number(m[2]));
  }

  const out: RichRecords = { meetings: [], participants: [], agendas: [], accessGrants: [], meetingChanges: [], minutes: [], minuteVersions: [], minuteEvents: [], actions: [], actionUpdates: [], notifications: [], audit: [] };
  let actNo = 200;
  let audNo = 0;
  let ntfNo = 0;

  const audit = (when: string, actorId: string, action: string, objectType: string, objectId: string | null, objectLabel: string, summary: string, changes: AuditRec["changes"] = null) => {
    audNo += 1;
    out.audit.push({ id: `aud-r${String(audNo).padStart(4, "0")}`, at: when.length === 16 ? `${when}:00${T}` : when, actorId, actorName: nameOf(actorId), actorRole: roleAt(profiles, actorId, when), action, objectType, objectId, objectLabel, summary, changes, outcome: "berhasil" });
  };
  const notify = (to: string, kind: NotificationRec["kind"], entityType: NotificationRec["entityType"], entityId: string, message: string, when: string, read: boolean) => {
    ntfNo += 1;
    out.notifications.push({ id: `ntf-r${String(ntfNo).padStart(3, "0")}`, recipientId: to, kind, entityType, entityId, message, createdAt: `${when}:00${T}`, readAt: read ? `${when}:00${T}` : null });
  };

  // Aktivitas administrasi (organisasi dan pengguna), termasuk perubahan role yang menunjukkan snapshot.
  audit("2026-09-01T09:00", "demo-super-admin", "Ubah", "Organisasi", "laz-fund-digital", "Fundraising Digital", "Divisi Fundraising Digital ditambahkan.");
  audit("2026-09-01T09:10", "demo-super-admin", "Ubah", "Organisasi", "laz-prog-distribusi", "Pendistribusian", "Divisi Pendistribusian ditambahkan.");
  audit("2026-09-02T10:00", "demo-super-admin", "Undang", "Pengguna", "usr-20", "Wulan Sari", "Pengguna diundang (undangan lokal).");
  audit("2026-09-03T11:00", "demo-super-admin", "Ubah", "Pengguna", "usr-02", "Maya Kusuma", "Penugasan diperbarui ke Fundraising.", [{ field: "Penugasan", before: "Staff Fundraising", after: "Manager Fundraising" }]);
  audit("2026-10-15T09:00", "demo-super-admin", "Ubah role", "Pengguna", "usr-01", "Hendra Wijaya", "Peran diubah dari Manager menjadi Kepala Divisi/Koordinator.", [{ field: "Peran", before: "manager", after: "kepala_divisi" }]);
  audit("2026-10-31T16:00", "demo-super-admin", "Nonaktifkan", "Pengguna", "usr-19", "Gilang Permana", "Akun dinonaktifkan (kontrak berakhir).");

  for (const mt of MEETINGS) {
    const unit = unitOf(mt.node);
    const month = Number(mt.date.slice(5, 7));
    seq[unit.code!] = (seq[unit.code!] ?? 0) + 1;
    const number = `YP/${unit.code}/${deptCodeOf(mt.node) ?? "UMUM"}/${String(seq[unit.code!]).padStart(3, "0")}/${ROMAN[month - 1]}/2026`;
    const created = `${mt.created}:00${T}`;
    const changed = mt.id === "mtg-216";

    out.meetings.push({
      id: mt.id, number, title: mt.title, purpose: mt.purpose, meetingTypeId: mt.type, orgNodeId: mt.node, classification: mt.cls, status: mt.st, mode: mt.mode,
      location: mt.loc || null, meetingUrl: mt.url ?? null, startsAt: at(mt.date, mt.start), endsAt: mt.end ? at(mt.date, mt.end) : null, endMode: mt.end ? "fixed" : "open",
      leaderId: mt.leader, notetakerId: mt.notetaker, createdBy: mt.by, cancelledAt: mt.st === "dibatalkan" ? at("2026-11-04", "10:00") : null, cancelReason: mt.cancel ?? null, deletedAt: null,
      createdAt: created, updatedAt: changed ? at("2026-11-09", "10:30") : created,
    });

    mt.parts.forEach(([userId, status, note], index) => {
      const answered = status !== "Belum konfirmasi";

      out.participants.push({ id: `mtp-${mt.id}-${index + 1}`, meetingId: mt.id, userId, attendanceStatus: status, absenceNote: note ?? null, respondedAt: answered ? created : null, positionLabel: ctx.labelOf(userId) });
    });
    mt.agenda.forEach(([topic, ownerId, minutes], index) => out.agendas.push({ id: `agd-${mt.id}-${index + 1}`, meetingId: mt.id, position: index + 1, topic, ownerId, durationMinutes: minutes }));

    audit(mt.created, mt.by, "Buat", "Rapat", mt.id, mt.title, `Rapat dijadwalkan (${number}).`, [{ field: "Waktu", before: null, after: `${mt.date} ${mt.start}-${mt.end ?? "sampai selesai"}` }]);

    if (mt.st === "dibatalkan") {
      audit("2026-11-04T10:00", mt.by, "Ubah", "Rapat", mt.id, mt.title, `Rapat dibatalkan. Alasan: ${mt.cancel}`);
      out.meetingChanges.push({ id: `chg-${mt.id}`, meetingId: mt.id, at: at("2026-11-04", "10:00"), byId: mt.by, summary: "Rapat dibatalkan", reason: mt.cancel ?? null });
    }

    if (changed) {
      audit("2026-11-09T10:30", mt.by, "Ubah", "Rapat", mt.id, mt.title, "Jam mulai diubah dan peserta ditambahkan.", [{ field: "Waktu", before: "10:00-sampai selesai", after: "09:00-sampai selesai" }]);
      out.meetingChanges.push({ id: `chg-${mt.id}`, meetingId: mt.id, at: at("2026-11-09", "10:30"), byId: mt.by, summary: "Jam mulai diubah dari 10.00 menjadi 09.00", reason: "Menyesuaikan jadwal direksi" });
    }

    // Notifikasi undangan untuk akun demo pada rapat mendatang/hari ini.
    if (["dijadwalkan", "berlangsung"].includes(mt.st)) {
      for (const [userId] of mt.parts.filter(([id]) => id !== mt.by && id.startsWith("demo-"))) {
        notify(userId, changed ? "pengingat" : "undangan", "meeting", mt.id, changed ? `Jadwal rapat "${mt.title}" berubah: mulai 09.00 WIB.` : `Anda diundang ke rapat "${mt.title}" pada ${mt.date}.`, mt.created, mt.date < "2026-11-11" && userId === M);
      }
    }

    if (mt.minute) {
      const mn = mt.minute;
      const content: MinuteContentRec = {
        agendaNotes: mn.notes.map((discussion, index) => ({ agendaOrder: index + 1, discussion })),
        conclusion: mn.concl, obstacles: mn.obs, recommendations: mn.rec,
        decisions: mn.decs.map((d, index) => ({ id: `d${index + 1}`, text: d.t, basis: d.b, needsAction: !!d.a })),
      };
      const started = at(mt.date, "17:00");
      const submitted = mn.submitted ? `${mn.submitted}:00${T}` : null;
      const decided = mn.decided ? `${mn.decided}:00${T}` : null;

      out.minutes.push({ meetingId: mt.id, status: mn.st, content, approvedById: mn.st === "disetujui" ? (mn.decider ?? null) : null, approvedAt: mn.st === "disetujui" ? decided : null, updatedAt: decided ?? submitted ?? started, updatedBy: mn.by });
      out.minuteEvents.push({ id: `mev-${mt.id}-1`, meetingId: mt.id, at: started, actorId: mn.by, action: "Notulen dibuat", note: null });
      audit(started, mn.by, "Buat", "Notulen", mt.id, mt.title, "Draf notulen dibuat.");

      if (submitted) {
        out.minuteVersions.push({ meetingId: mt.id, version: 1, savedAt: submitted, savedById: mn.by, reason: "Diajukan untuk tinjauan", content: structuredClone(content) });
        out.minuteEvents.push({ id: `mev-${mt.id}-2`, meetingId: mt.id, at: submitted, actorId: mn.by, action: "Diajukan untuk tinjauan", note: "Versi 1" });
        audit(submitted, mn.by, "Ajukan", "Notulen", mt.id, mt.title, "Notulen diajukan untuk tinjauan (versi 1).");
        notify(mn.decider ?? mt.leader, "notulen-review", "meeting", mt.id, `Notulen "${mt.title}" menunggu tinjauan Anda.`, mn.submitted!, mn.st !== "menunggu_review");
      }

      if (decided && mn.decider) {
        const map = { disetujui: ["Disetujui", "Setujui", "notulen-disetujui"], revisi: ["Revisi diminta", "Minta revisi", "notulen-revisi"], ditolak: ["Ditolak", "Tolak", "notulen-revisi"] } as const;
        const [eventName, auditName, kind] = map[mn.st as "disetujui" | "revisi" | "ditolak"];

        out.minuteEvents.push({ id: `mev-${mt.id}-3`, meetingId: mt.id, at: decided, actorId: mn.decider, action: eventName, note: mn.note ?? null });
        audit(decided, mn.decider, auditName, "Notulen", mt.id, mt.title, mn.st === "disetujui" ? "Notulen disetujui." : `${eventName}. ${mn.note ?? ""}`.trim());
        notify(mn.by, kind, "meeting", mt.id, mn.st === "disetujui" ? `Notulen "${mt.title}" disetujui.` : `Notulen "${mt.title}": ${mn.note}`, mn.decided!, mn.st === "disetujui");

        // CEO menerima ringkasan keputusan lintas unit (PRD 5) ketika notulen disetujui; yang terbaru belum dibaca.
        if (mn.st === "disetujui") notify("demo-ceo", "notulen-disetujui", "meeting", mt.id, `Notulen "${mt.title}" disetujui: ${mn.decs.length} keputusan tersedia di ringkasan lintas unit.`, mn.decided!, mn.decided! < "2026-10-25");
      }
    }

    for (const a of mt.actions ?? []) {
      actNo += 1;
      const id = `act-${actNo}`;
      const last = a.ups.at(-1);
      const mnDecided = mt.minute?.decided ? `${mt.minute.decided}:00${T}` : created;
      const decisionId = `d${a.dec + 1}`;

      out.actions.push({
        id, number: `AI-${actNo}`, title: mt.minute!.decs[a.dec].t.replace(/\.$/, ""), meetingId: mt.id, decisionId, picId: a.pic, supporterIds: a.sup ?? [], deadline: a.deadline, priority: a.pr, status: a.st,
        progress: a.pg, expectedResult: a.res, verifierId: a.ver, completedAt: a.done ?? null, createdBy: mt.minute?.decider ?? a.ver, createdAt: mnDecided, updatedAt: last ? `${last[0]}:00${T}` : mnDecided,
      });
      out.actionUpdates.push({ id: `upd-${id}-0`, actionId: id, at: mnDecided, actorId: mt.minute?.decider ?? a.ver, action: "Tindak lanjut dibuat", status: "belum_dimulai", progress: 0, note: null, obstacle: null, evidence: null });
      audit(mnDecided, mt.minute?.decider ?? a.ver, "Buat", "Action item", id, mt.minute!.decs[a.dec].t, `Tugas AI-${actNo} dibuat dari keputusan rapat.`);
      notify(a.pic, "tugas-baru", "action", id, `Anda ditugaskan: ${mt.minute!.decs[a.dec].t.replace(/\.$/, "")} (batas waktu ${a.deadline}).`, (mt.minute?.decided ?? mt.created).slice(0, 16), a.st === "selesai");

      a.ups.forEach(([when, actorId, action, status, progress, note, obstacle, evidence], index) => {
        out.actionUpdates.push({ id: `upd-${id}-${index + 1}`, actionId: id, at: `${when}:00${T}`, actorId, action, status, progress, note: note ?? null, obstacle: obstacle ?? null, evidence: evidence ?? null });
        audit(when, actorId, action.startsWith("Diverifikasi") ? "Verifikasi" : "Ubah", "Action item", id, mt.minute!.decs[a.dec].t, `${action} (${progress}%).`);

        if (status === "menunggu_verifikasi") notify(a.ver, "verifikasi", "action", id, `Tugas AI-${actNo} menunggu verifikasi Anda.`, when, a.st === "selesai");
        if (status === "selesai") notify(a.pic, "tugas-selesai", "action", id, `Tugas AI-${actNo} dinyatakan selesai.`, when, true);
      });
    }
  }

  // Penugasan ulang (alur tindak lanjut tambahan) pada tugas yang belum dimulai.
  const reassign = out.actions.find((a) => a.id === "act-207");

  if (reassign) {
    reassign.picId = "u10";
    out.actionUpdates.push({ id: "upd-act-207-9", actionId: "act-207", at: at("2026-11-04", "09:00"), actorId: "usr-17", action: "Penugasan diubah", status: reassign.status, progress: reassign.progress, note: "PIC dialihkan dari Tomi Ardiansyah ke Umar Faruq. Alasan: lebih mengenal calon penyedia konsumsi.", obstacle: null, evidence: null });
    audit("2026-11-04T09:00", "usr-17", "Ubah", "Action item", "act-207", reassign.title, "Penugasan AI-207 diubah. Alasan: lebih mengenal calon penyedia konsumsi.", [{ field: "PIC", before: "Tomi Ardiansyah", after: "Umar Faruq" }]);
  }

  out.audit.sort((a, b) => a.at.localeCompare(b.at));
  out.audit.forEach((e, index) => (e.id = `aud-r${String(index + 1).padStart(4, "0")}`));

  return out;
}

/** Status ActionStatus dan Priority dipakai oleh tipe di atas; diekspor agar tes dapat memeriksa cakupan variasi data. */
export const RICH_MEETING_IDS = MEETINGS.map((m) => m.id);
export type { ActionStatus };
