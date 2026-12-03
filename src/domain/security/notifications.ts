/**
 * Notifikasi insiden keamanan untuk Super Admin (Mode Demo), melalui sistem notifikasi YANG SUDAH ADA.
 *
 * Notifikasi DITURUNKAN dari insiden tersimpan (seperti pengingat dan item tertunda): tidak ada tabel kedua dan tidak ada
 * sistem notifikasi terpisah. Konsekuensinya:
 *  - satu notifikasi per insiden (ID stabil `keamanan:<incidentId>`), bukan per peristiwa;
 *  - status baca disimpan di `notificationReads` per pengguna dan TIDAK terkait status insiden: membaca tidak mengakui,
 *    mengendalikan, atau menyelesaikan insiden; mengakui insiden tidak menandai notifikasi dibaca;
 *  - hanya Super Admin yang pernah menerimanya (diperiksa di sini, pada data, bukan hanya di UI);
 *  - pengulangan simulasi yang sama selama insidennya masih terbuka digabung menjadi satu notifikasi dengan hitungan.
 *
 * Produksi: lihat docs/production/SECURITY_NOTIFICATION_ARCHITECTURE.md. Pengiriman nyata TIDAK disimulasikan di sini.
 */

import { OPEN_STATUSES } from "@/domain/security/selectors";
import { SCENARIO_BY_ID } from "@/domain/security/catalog";
import type { EvidenceStatus, SecurityIncidentRec, Severity } from "@/domain/security/types";
import { SEVERITY_RANK } from "@/domain/security/types";
import { isAdmin } from "@/domain/policy";
import type { Actor, DemoDb } from "@/domain/types";
import type { Notification } from "@/lib/notifications";

export const SECURITY_KIND_PREFIX = "keamanan:";
export const SECURITY_HREF_PATH = "/security";

export const securityHref = (incidentId: string) => `${SECURITY_HREF_PATH}?incident=${incidentId}`;
export const parseSecurityHref = (href: string): string | null => /^\/security\?incident=(INC-\d+)$/.exec(href)?.[1] ?? null;

const SEV_LABEL: Record<Severity, string> = { critical: "KRITIS", high: "TINGGI", medium: "SEDANG", low: "RENDAH" };
const CAT_LABEL: Record<SecurityIncidentRec["category"], string> = {
  authentication: "Autentikasi",
  authorization: "Otorisasi",
  database: "Basis data/aplikasi",
  audit_integrity: "Integritas audit",
  data_protection: "Perlindungan data",
};
const EVIDENCE_LABEL: Record<EvidenceStatus, string> = {
  preserved: "Bukti tersimpan",
  partial: "Bukti sebagian",
  missing: "Bukti tidak tersedia",
  unreliable: "Bukti tidak andal",
};
const OUTCOME_TEXT: Record<SecurityIncidentRec["outcome"], string> = {
  A: "Kejadian terdeteksi dan diblokir oleh kontrol.",
  B: "Pencatatan audit normal gagal; saluran independen menjadi sumber bukti.",
  C: "Kontrol aplikasi mungkin dilewati; lapisan lain melihat kejadian.",
  D: "Integritas audit log mungkin terganggu; audit bisnis normal tidak lagi dapat dipercaya sepenuhnya.",
  E: "Kejadian tidak terekam oleh pemantauan; sistem tidak dapat menjamin visibilitas insiden yang lengkap.",
  F: "Ada dugaan serangan berhasil; cakupan dampak belum dapat dipastikan.",
  G: "Kejadian terdeteksi tanpa pemblokiran.",
};

/** Insiden yang layak diberi tahu: keparahan tinggi/kritis, hasil bermasalah (B-F), atau kampanye multi-tahap. */
export function warrantsNotification(i: SecurityIncidentRec): boolean {
  return SEVERITY_RANK[i.severity] >= SEVERITY_RANK.high || ["B", "C", "D", "E", "F"].includes(i.outcome) || i.kind === "campaign";
}

const fingerprint = (i: SecurityIncidentRec) => `${i.kind}|${i.scenarioIds.join(",")}|${i.outcome}|${JSON.stringify(i.env)}`;

/** Peta insiden -> insiden perwakilan (penerima notifikasi). Insiden terbuka yang identik digabung ke yang paling awal. */
export function notificationGroups(db: DemoDb): { rep: SecurityIncidentRec; members: SecurityIncidentRec[] }[] {
  const incidents = [...(db.securityIncidents ?? [])].filter(warrantsNotification).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.incidentId.localeCompare(b.incidentId));
  const open = new Map<string, { rep: SecurityIncidentRec; members: SecurityIncidentRec[] }>();
  const out: { rep: SecurityIncidentRec; members: SecurityIncidentRec[] }[] = [];

  for (const i of incidents) {
    const key = fingerprint(i);
    const group = open.get(key);

    if (group && OPEN_STATUSES.includes(group.rep.status) && OPEN_STATUSES.includes(i.status)) {
      group.members.push(i);
      continue;
    }

    const fresh = { rep: i, members: [i] };

    out.push(fresh);
    if (OPEN_STATUSES.includes(i.status)) open.set(key, fresh);
    else open.delete(key);
  }

  return out;
}

function buildOne(rep: SecurityIncidentRec, members: SecurityIncidentRec[], read: boolean): Notification & { read: boolean } {
  const def = rep.kind === "single" ? SCENARIO_BY_ID[rep.scenarioIds[0]!] : undefined;
  const component = def?.component ?? "Beberapa komponen (kampanye multi-tahap)";
  const description = rep.kind === "campaign" ? `Kampanye ${rep.steps.length} tahap; hasil terburuk ${rep.outcome}. ${OUTCOME_TEXT[rep.outcome]}` : `${def?.description ?? ""} ${OUTCOME_TEXT[rep.outcome]}`.trim();
  const first = rep.recommendedResponse[0]?.text ?? "Tinjau insiden pada Konsol Pemantauan Keamanan.";
  const advice = rep.escalationAdvice === "both" ? " Hubungi DBA atau IT/Security." : rep.escalationAdvice === "dba" ? " Hubungi DBA." : rep.escalationAdvice === "it_security" ? " Hubungi IT/Security." : "";
  const repeats = members.length > 1 ? ` Terulang ${members.length} kali selama insiden masih terbuka (terakhir ${members.at(-1)!.createdAt.slice(0, 16).replace("T", " ")}).` : "";

  return {
    id: `${SECURITY_KIND_PREFIX}${rep.incidentId}`,
    kind: "keamanan",
    category: "Keamanan",
    title: `${SEV_LABEL[rep.severity]} — ${rep.title}`,
    body: [
      "SIMULATED EVENT (simulasi Mode Demo).",
      `${description}`,
      `Kategori: ${CAT_LABEL[rep.category]}. Komponen: ${component}.`,
      `Terdeteksi: ${rep.createdAt.slice(0, 16).replace("T", " ")}. ${EVIDENCE_LABEL[rep.evidenceStatus]}.`,
      `Tindakan segera: ${first}${advice}${repeats}`,
    ].join(" "),
    at: rep.createdAt,
    href: securityHref(rep.incidentId),
    urgent: SEVERITY_RANK[rep.severity] >= SEVERITY_RANK.high,
    read,
  };
}

/** Hanya Super Admin aktif yang menerima. Peran lain: daftar kosong (dijaga pada data, bukan pada UI). */
export function selectSecurityNotifications(db: DemoDb, actor: Actor): (Notification & { read: boolean })[] {
  if (!isAdmin(db, actor)) return [];

  const readKeys = new Set((db.notificationReads ?? []).filter((r) => r.userId === actor.id).map((r) => r.key));

  return notificationGroups(db).map(({ rep, members }) => buildOne(rep, members, readKeys.has(`${SECURITY_KIND_PREFIX}${rep.incidentId}`)));
}
