/**
 * Indeks pencarian header produksi (lintas modul), setara dengan pencarian global Mode Demo. Murni.
 * Data masukannya SUDAH dibatasi hak akses pengguna (RLS di server); di sini tidak ada penyaringan akses.
 */
import { buildDecisionRows, type ActionItem } from "@/lib/actions";
import { meetingTypeName, type Meeting } from "@/lib/meetings";
import { unitNameOf } from "@/lib/meeting-units";
import type { Minute } from "@/lib/minutes";

export type SearchEntry = {
  key: string;
  kind: "rapat" | "notulen" | "keputusan" | "tindak-lanjut" | "pengguna";
  title: string;
  subtitle: string;
  status?: string;
  href: string;
  /** Teks tambahan yang ikut dicari. */
  text: string;
};

const KINDS: SearchEntry["kind"][] = ["rapat", "notulen", "keputusan", "tindak-lanjut", "pengguna"];
const norm = (value: string) => value.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

export function buildSearchIndex(data: { meetings: Meeting[]; minutes: Minute[]; actions: ActionItem[] }): SearchEntry[] {
  const meetings = new Map(data.meetings.map((m) => [m.id, m]));

  return [
    ...data.meetings.map((m): SearchEntry => ({
      key: `rapat:${m.id}`, kind: "rapat", title: m.title, subtitle: `${m.number} · ${m.date} · ${unitNameOf(m) ?? ""}`, status: m.status, href: `/meetings/${m.id}`,
      text: [m.number, m.leader, m.notetaker, m.purpose, m.location, m.status, m.classification, meetingTypeName(m), unitNameOf(m) ?? "", ...m.participants.map((p) => p.name), ...m.agenda.map((a) => `${a.topic} ${a.owner}`)].join(" "),
    })),
    ...data.minutes.flatMap((n): SearchEntry[] => {
      const meeting = meetings.get(n.meetingId);

      if (!meeting || n.status === "Belum dibuat") return [];

      return [{
        key: `notulen:${n.meetingId}`, kind: "notulen", title: `Notulen: ${meeting.title}`, subtitle: `${meeting.date} · Notulis ${meeting.notetaker || "belum ditetapkan"}`, status: n.status, href: `/minutes/${n.meetingId}`,
        text: [meeting.notetaker, n.status, n.content.conclusion, n.content.obstacles, n.content.recommendations, ...n.content.agendaNotes.flatMap((a) => [a.discussion, a.keyPoints, a.facts, a.inputs, a.issues])].join(" "),
      }];
    }),
    ...buildDecisionRows(data.actions, data.minutes).flatMap((row): SearchEntry[] => {
      const meeting = meetings.get(row.meetingId);

      return meeting ? [{ key: `keputusan:${row.key}`, kind: "keputusan", title: row.text, subtitle: meeting.title, status: row.status, href: `/decisions?q=${encodeURIComponent(row.text.slice(0, 60))}`, text: `${row.basis} ${meeting.title}` }] : [];
    }),
    ...data.actions.map((a): SearchEntry => ({
      key: `aksi:${a.id}`, kind: "tindak-lanjut", title: a.title, subtitle: `${a.number} · PIC ${a.pic} · batas waktu ${a.deadline}`, status: a.status, href: `/action-items/${a.id}`,
      text: `${a.number} ${a.pic} ${a.verifier} ${a.status} ${a.expectedResult}`,
    })),
  ];
}

/** Semua kata harus cocok; awalan judul lebih tinggi daripada kata di judul, lalu teks lain. */
export function searchIndex(index: readonly SearchEntry[], query: string, perKind = 4, total = 12): SearchEntry[] {
  const terms = norm(query).split(/\s+/).filter(Boolean);

  if (terms.length === 0 || norm(query).length < 2) return [];

  const scored = index.flatMap((entry) => {
    const title = norm(entry.title);

    if (!terms.every((t) => `${title} ${norm(entry.text)}`.includes(t))) return [];

    return [{ entry, score: title.startsWith(terms[0]) ? 3 : terms.every((t) => title.includes(t)) ? 2 : 1 }];
  });

  scored.sort((a, b) => b.score - a.score || a.entry.title.localeCompare(b.entry.title, "id"));

  return KINDS.flatMap((kind) => scored.filter((s) => s.entry.kind === kind).slice(0, perKind).map((s) => s.entry)).slice(0, total);
}
