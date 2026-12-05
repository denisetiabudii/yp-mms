/**
 * Notulen produksi (logika murni): baris database -> bentuk yang dipakai editor bersama, dan pemetaan galat.
 * Tidak mengimpor Mode Demo atau data dummy.
 */
import type { Meeting, MinuteStatus } from "@/lib/meeting-data/model";
import type { Minute, MinuteContent } from "@/lib/minutes";

export type { MinuteContent };

export type DbMinuteStatus = "draft" | "menunggu_review" | "revisi" | "ditolak" | "disetujui";

export const MINUTE_STATUS_FROM_DB: Record<DbMinuteStatus, MinuteStatus> = {
  draft: "Draf",
  menunggu_review: "Menunggu Tinjauan",
  revisi: "Revisi",
  ditolak: "Ditolak",
  disetujui: "Disetujui",
};

export type MinuteRow = { status: DbMinuteStatus; content: Partial<MinuteContent>; row_version: number; approved_by?: string | null; approved_at?: string | null };
export type MinuteVersionRow = { version: number; saved_at: string; saved_by: string; reason: string; content: Partial<MinuteContent> };
export type MinuteEventRow = { id: number | string; at: string; actor_id: string; action: string; note: string | null };

/**
 * Catatan agenda mengikuti agenda rapat SAAT INI (kunci = urutan, sama dengan Demo): agenda tanpa catatan tampil kosong.
 * Tanpa baris = belum dibuat, versi 0.
 */
/** Isi tersimpan pada agenda rapat saat ini; versi lama memakai urutan agenda yang tercatat di versinya. */
function toContent(content: Partial<MinuteContent>, orders: readonly number[]): MinuteContent {
  const notes = new Map((content.agendaNotes ?? []).map((n) => [n.agendaOrder, n]));

  return {
    agendaNotes: orders.map((order) => ({ ...notes.get(order), agendaOrder: order, discussion: notes.get(order)?.discussion ?? "" })),
    conclusion: content.conclusion ?? "",
    obstacles: content.obstacles ?? "",
    recommendations: content.recommendations ?? "",
    decisions: (content.decisions ?? []).map((d) => ({ ...d, category: d.category ?? "", ownerId: d.ownerId ?? "" })),
  };
}

/** Nama penanggung jawab keputusan untuk pembaca yang tidak memiliki daftar orang. Tidak ikut disimpan database. */
function withOwnerNames(content: MinuteContent, names: ReadonlyMap<string, string>): MinuteContent {
  return { ...content, decisions: content.decisions.map((d) => (d.ownerId && names.has(d.ownerId) ? { ...d, ownerName: names.get(d.ownerId) } : d)) };
}

export function toMinute(meeting: Meeting, row: MinuteRow | null, events: readonly MinuteEventRow[], names: ReadonlyMap<string, string>, versions: readonly MinuteVersionRow[] = []): Minute {
  const nameOf = (id: string) => names.get(id) ?? "(nama tidak tersedia)";

  return {
    meetingId: meeting.id,
    status: row ? MINUTE_STATUS_FROM_DB[row.status] : "Belum dibuat",
    content: withOwnerNames(toContent(row?.content ?? {}, meeting.agenda.map((a) => a.order)), names),
    // Versi dibuat saat pengajuan, sama dengan Demo yang tidak memversikan draf.
    versions: [...versions]
      .sort((a, b) => a.version - b.version)
      .map((v) => ({ version: v.version, savedAt: v.saved_at, savedBy: nameOf(v.saved_by), reason: v.reason, content: toContent(v.content, (v.content.agendaNotes ?? []).map((n) => n.agendaOrder)) })),
    approvedBy: row?.approved_by ? nameOf(row.approved_by) : undefined,
    approvedAt: row?.approved_at ?? undefined,
    events: [...events]
      .sort((a, b) => b.at.localeCompare(a.at))
      .map((e) => ({ id: String(e.id), at: e.at, actor: nameOf(e.actor_id), action: e.action, note: e.note ?? undefined })),
  };
}

/** Pesan untuk pengguna; hanya pesan validasi tulisan fungsi kita yang diteruskan. */
export function mapMinuteDbError(error: { code?: string; message?: string } | null | undefined): string {
  switch (error?.code) {
    case "42501":
      return "Anda tidak berwenang. Draf disusun dan diajukan notulis rapat yang ditugaskan; tinjauan oleh pimpinan rapat.";
    case "P0002":
      return "Rapat tidak ditemukan.";
    case "YP001":
      return "Notulen sudah berubah. Muat ulang lalu coba lagi.";
    case "22023":
    case "55000":
      return error.message || "Data tidak valid.";
    case "42883":
    case "PGRST202":
      return "Penyimpanan notulen belum diaktifkan di lingkungan ini.";
    default:
      return "Draf belum tersimpan. Coba lagi.";
  }
}
