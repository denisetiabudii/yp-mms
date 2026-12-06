import { BrandLogo } from "@/components/brand-logo";
import type { ActionItem } from "@/lib/actions";
import { formatDateTime, type MinuteVersion } from "@/lib/minutes";
import { formatDate, formatTimeRange, type Meeting } from "@/lib/meetings";

/**
 * Bagian yang hanya muncul saat dicetak/disimpan PDF: identitas, daftar hadir, dan tindak lanjut (PRD 18). Isi
 * pembahasan, kesimpulan, dan keputusan sudah ada di editor. Hanya memuat data yang boleh dilihat pengguna.
 */
/**
 * Kop surat dokumen cetak: logo Yuk Peduli yang sudah ada (tanpa mengganti atau membuat logo baru), identitas organisasi,
 * dan jenis dokumen. Hanya tampil saat dicetak/PDF.
 */
export function MinuteLetterhead() {
  return (
    <header data-print-letterhead className="hidden print:flex">
      <BrandLogo className="h-14" />
      <div>
        <p className="print-org">Yuk Peduli Grup</p>
        <p className="print-doc">Notulen Rapat</p>
      </div>
    </header>
  );
}

/** `part` mengikuti urutan dokumen: "header" sebelum pembahasan, "actions" sesudah keputusan. */
export function MinutePrintSections({ meeting, actions, part, versions = [] }: { meeting: Meeting; actions: ActionItem[]; part: "header" | "actions"; versions?: MinuteVersion[] }) {
  const identity: [string, string][] = [
    ["Nomor rapat", meeting.number || "—"],
    ["Waktu", `${formatDate(meeting.date)}, ${formatTimeRange(meeting.startTime, meeting.endTime)}`],
    ["Tempat / tautan", [meeting.location, meeting.link].filter(Boolean).join(" · ") || "—"],
    ["Pimpinan rapat", meeting.leader || "—"],
    ["Notulis", meeting.notetaker || "—"],
    ["Moderator", meeting.moderator || "—"],
    ["Klasifikasi", meeting.classification],
  ];
  const cell = "border border-slate-400 px-2 py-1 text-left align-top";

  return (
    <div data-print-sections={part} className="hidden space-y-4 text-xs text-black print:block">
      {part === "header" && (
      <>
      <section>
        <h2 className="mb-1 text-sm font-bold">Identitas Rapat</h2>
        <table className="w-full border-collapse">
          <tbody>
            {identity.map(([label, value]) => (
              <tr key={label}>
                <th className={`${cell} w-40`}>{label}</th>
                <td className={cell}>{value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section>
        <h2 className="mb-1 text-sm font-bold">Daftar Peserta ({meeting.participants.length})</h2>
        <table className="w-full border-collapse">
          <thead>
            <tr>{["Nama", "Jabatan", "Kehadiran", "Catatan"].map((h) => <th key={h} className={cell}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {meeting.participants.map((p) => (
              <tr key={p.name}>
                <td className={cell}>{p.name}</td>
                <td className={cell}>{p.position}</td>
                <td className={cell}>{p.attendance}</td>
                <td className={cell}>{p.note || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      </>
      )}
      {part === "actions" && (
      <section>
        <h2 className="mb-1 text-sm font-bold">Tindak Lanjut ({actions.length})</h2>
        {actions.length === 0 ? (
          <p>Belum ada tindak lanjut untuk rapat ini.</p>
        ) : (
          <table className="w-full border-collapse">
            <thead>
              <tr>{["Nomor", "Tugas", "PIC", "Batas waktu", "Status"].map((h) => <th key={h} className={cell}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {actions.map((a) => (
                <tr key={a.id}>
                  <td className={cell}>{a.number}</td>
                  <td className={cell}>{a.title}</td>
                  <td className={cell}>{a.pic}</td>
                  <td className={cell}>{formatDate(a.deadline)}{a.deadlineTime ? ` ${a.deadlineTime}` : ""}</td>
                  <td className={cell}>{a.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      )}
      {part === "actions" && versions.length > 0 && (
        <section>
          <h2 className="mb-1 text-sm font-bold">Riwayat Versi dan Revisi ({versions.length})</h2>
          <table className="w-full border-collapse">
            <thead>
              <tr>{["Versi", "Waktu", "Disimpan oleh", "Keterangan"].map((h) => <th key={h} className={cell}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {versions.map((v) => (
                <tr key={v.version}>
                  <td className={cell}>{v.version}</td>
                  <td className={cell}>{formatDateTime(v.savedAt)}</td>
                  <td className={cell}>{v.savedBy}</td>
                  <td className={cell}>{v.reason || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
