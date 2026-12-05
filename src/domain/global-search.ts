/**
 * Pencarian global Mode Demo (fungsi murni, adapter-netral).
 *
 * KEAMANAN: otorisasi diterapkan SEBELUM pencocokan. Korpus hanya dibangun dari keluaran selektor yang sudah menyaring
 * rekaman menurut peran dan cakupan pengguna (selectVisibleMeetings/Minutes/Actions, notifikasi milik sendiri). Rekaman
 * yang tidak boleh dilihat tidak pernah masuk korpus, sehingga judul, nama, nomor, dan metadatanya tidak bisa muncul
 * lewat saran, jumlah, atau pratinjau. Pengguna (direktori) hanya dicari oleh Super Admin, mengikuti kewenangan
 * administrasi yang sudah ada. Tautan hanya ke rute yang sudah ada; keputusan tidak punya halaman detail sehingga
 * menuju halaman induk (/decisions) dengan kata kunci.
 *
 * Ini bukan penegak keamanan produksi: produksi memakai akses data server dan RLS (lihat docs/testing).
 */

import { buildDecisionRows } from "@/lib/actions";
import { selectNotifications } from "@/domain/notification-selectors";
import { isAdmin } from "@/domain/policy";
import { selectDirectory, selectVisibleActions, selectVisibleMeetings, selectVisibleMinutes } from "@/domain/selectors";
import type { Actor, DemoDb } from "@/domain/types";
import { getUnit } from "@/lib/meetings";
import { ROLE_LABELS } from "@/lib/auth/roles";

export type SearchKind = "rapat" | "notulen" | "keputusan" | "tindak-lanjut" | "pengguna" | "notifikasi";

export type SearchSuggestion = {
  key: string;
  kind: SearchKind;
  title: string;
  subtitle: string;
  status?: string;
  /** Rute aplikasi (tanpa awalan /demo; awalan ditambahkan oleh antarmuka). */
  href: string;
  /** Kata yang cocok pada judul untuk penyorotan. */
  score: number;
};

export const SEARCH_KIND_LABEL: Record<SearchKind, string> = {
  rapat: "Rapat",
  notulen: "Notulen",
  keputusan: "Keputusan",
  "tindak-lanjut": "Tindak lanjut",
  pengguna: "Pengguna",
  notifikasi: "Notifikasi",
};

const norm = (value: string) => value.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Skor: awalan judul > kata di judul > cocok di metadata. 0 = tidak cocok. Semua kata kueri harus cocok. */
function score(title: string, haystack: string, terms: string[]): number {
  const t = norm(title);
  const h = norm(`${title} ${haystack}`);

  if (!terms.every((term) => h.includes(term))) return 0;

  return t.startsWith(terms[0]) ? 3 : terms.every((term) => t.includes(term)) ? 2 : 1;
}

export function searchDemo(db: DemoDb, actor: Actor, query: string, today: string, perKind = 4, total = 12): SearchSuggestion[] {
  const terms = norm(query).split(/\s+/).filter(Boolean);

  if (terms.length === 0 || norm(query).length < 2) return [];

  const out: SearchSuggestion[] = [];
  const push = (s: Omit<SearchSuggestion, "score"> & { score: number }) => s.score > 0 && out.push(s);

  const meetings = selectVisibleMeetings(db, actor);
  const meetingIds = new Set(meetings.map((m) => m.id));
  const titleOf = new Map(meetings.map((m) => [m.id, m.title]));

  for (const m of meetings) {
    const people = m.participants.map((p) => p.name).join(" ");
    const hay = [m.number, m.leader, m.notetaker, m.purpose, m.location, m.status, m.classification, getUnit(m.unitId)?.name ?? "", people, m.agenda.map((a) => `${a.topic} ${a.owner}`).join(" ")].join(" ");

    push({ key: `rapat:${m.id}`, kind: "rapat", title: m.title, subtitle: `${m.number} · ${m.date} · ${getUnit(m.unitId)?.name ?? m.unitId}`, status: m.status, href: `/meetings/${m.id}`, score: score(m.title, hay, terms) });
  }

  const minutes = selectVisibleMinutes(db, actor);

  for (const mn of minutes) {
    const meeting = meetings.find((m) => m.id === mn.meetingId);

    if (!meeting) continue;

    const body = [mn.content.conclusion, mn.content.agendaNotes.flatMap((n) => [n.discussion, n.keyPoints, n.facts, n.inputs, n.issues]).join(" ")].join(" ");

    push({ key: `notulen:${mn.meetingId}`, kind: "notulen", title: `Notulen: ${meeting.title}`, subtitle: `${meeting.date} · Notulis ${meeting.notetaker || "belum ditetapkan"}`, status: mn.status, href: `/minutes/${mn.meetingId}`, score: score(meeting.title, `${meeting.notetaker} ${mn.status} ${body}`, terms) });
  }

  const actions = selectVisibleActions(db, actor);

  for (const row of buildDecisionRows(actions, minutes)) {
    if (!meetingIds.has(row.meetingId)) continue;

    push({ key: `keputusan:${row.key}`, kind: "keputusan", title: row.text, subtitle: `${titleOf.get(row.meetingId) ?? ""}`, status: row.status, href: `/decisions?q=${encodeURIComponent(row.text.slice(0, 60))}`, score: score(row.text, `${row.basis} ${titleOf.get(row.meetingId) ?? ""}`, terms) });
  }

  for (const a of actions) {
    push({ key: `aksi:${a.id}`, kind: "tindak-lanjut", title: a.title, subtitle: `${a.number} · PIC ${a.pic} · batas waktu ${a.deadline}`, status: a.status, href: `/action-items/${a.id}`, score: score(a.title, `${a.number} ${a.pic} ${a.verifier} ${a.status} ${a.expectedResult}`, terms) });
  }

  if (isAdmin(db, actor)) {
    for (const p of selectDirectory(db)) {
      const email = db.accounts.find((x) => x.userId === p.id)?.email ?? "";

      push({ key: `pengguna:${p.id}`, kind: "pengguna", title: p.name, subtitle: `${ROLE_LABELS[p.role]} · ${p.position || "tanpa penugasan"}`, href: `/users?q=${encodeURIComponent(p.name)}`, score: score(p.name, `${email} ${ROLE_LABELS[p.role]} ${p.position}`, terms) });
    }
  }

  for (const n of selectNotifications(db, actor, today)) {
    push({ key: `notifikasi:${n.id}`, kind: "notifikasi", title: n.title, subtitle: n.body, href: n.href, score: score(n.title, n.body, terms) });
  }

  const byKind = new Map<SearchKind, SearchSuggestion[]>();

  for (const s of out.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, "id"))) {
    const list = byKind.get(s.kind) ?? [];

    if (list.length < perKind) byKind.set(s.kind, [...list, s]);
  }

  return (["rapat", "notulen", "keputusan", "tindak-lanjut", "pengguna", "notifikasi"] as SearchKind[]).flatMap((k) => byKind.get(k) ?? []).slice(0, total);
}

/** Pecah teks menjadi bagian biasa dan bagian yang cocok (untuk penyorotan). */
export function highlightParts(text: string, query: string): { text: string; match: boolean }[] {
  const terms = norm(query).split(/\s+/).filter((t) => t.length >= 2);
  const lower = norm(text);
  const marks = new Array<boolean>(text.length).fill(false);

  for (const term of terms) {
    let from = 0;

    while (from < lower.length) {
      const at = lower.indexOf(term, from);

      if (at < 0) break;

      for (let i = at; i < at + term.length && i < marks.length; i += 1) marks[i] = true;
      from = at + term.length;
    }
  }

  const parts: { text: string; match: boolean }[] = [];

  for (let i = 0; i < text.length; i += 1) {
    const last = parts[parts.length - 1];

    if (last && last.match === marks[i]) last.text += text[i];
    else parts.push({ text: text[i], match: marks[i] });
  }

  return parts;
}
