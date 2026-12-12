"use client";

import * as React from "react";
import { Download } from "lucide-react";

import { DemoAuditReaderOnly } from "@/components/demo/admin-guard";
import { useDemoDb, useDemoSession } from "@/components/demo/use-demo";
import { auditVisibleTo, isGroupAdmin } from "@/domain/policy";
import { clockIso } from "@/domain/core";
import { ROLE_LABELS } from "@/lib/auth/roles";
import { AUDIT_SINCE_OPTIONS, auditTerm, csvCell } from "@/lib/audit";
import { hoursOfRange, withinLastHours } from "@/lib/audit-groups";
import { ROLE_DISPLAY_ORDER } from "@/lib/role-identity";
import { formatDate } from "@/lib/meetings";

const PAGE = 25;
const field = "h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700";

const stamp = (iso: string) => `${formatDate(iso.slice(0, 10))} ${iso.slice(11, 16)}`;

/**
 * Audit log demo: riwayat aktivitas bisnis pada data demo (satu log bersama untuk semua akun demo), terpisah dari
 * audit log produksi dan dari log integrasi database mana pun. Super Admin atau penugasan Auditor (PRD §13).
 */
export default function DemoAuditLogPage() {
  const db = useDemoDb();
  const session = useDemoSession();
  const [q, setQ] = React.useState("");
  const [action, setAction] = React.useState("all");
  const [object, setObject] = React.useState("all");
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const [since, setSince] = React.useState("");
  const [roleFilter, setRoleFilter] = React.useState("all");
  const [actor, setActor] = React.useState("all");
  const [shown, setShown] = React.useState<Record<string, number>>({});

  const rows = React.useMemo(() => {
    const keyword = q.trim().toLowerCase();

    // "Sekarang" di Mode Demo = jam simulasi (bukan jam perangkat), agar rentang relatif konsisten dengan data demo.
    const now = db ? Date.parse(clockIso(db)) : 0;

    return withinLastHours([...(db && session ? db.audit.filter((e) => auditVisibleTo(db, session.actor, e)) : [])].reverse(), now, hoursOfRange(since))
      .filter((e) => roleFilter === "all" || (roleFilter === "unknown" ? !e.actorRole : e.actorRole === roleFilter))
      .filter((e) => actor === "all" || e.actorId === actor)
      .filter((e) => (action === "all" || e.action === action) && (object === "all" || e.objectType === object))
      .filter((e) => !from || e.at.slice(0, 10) >= from)
      .filter((e) => !to || e.at.slice(0, 10) <= to)
      .filter((e) => !keyword || [e.actorName, e.objectLabel, e.summary, e.action].join(" ").toLowerCase().includes(keyword));
  }, [db, session, q, action, object, from, to, since, roleFilter, actor]);

  if (!db || !session) return null;

  const visible = db.audit.filter((e) => auditVisibleTo(db, session.actor, e));
  const unitOnly = !isGroupAdmin(db, session.actor) && !!db.adminScopes?.some((x) => x.userId === session.actor.id);

  const actions = Array.from(new Set(visible.map((e) => e.action))).sort();
  const objects = Array.from(new Set(visible.map((e) => e.objectType))).sort();
  const actors = Array.from(new Map(visible.map((e) => [e.actorId, e.actorName])).entries()).sort((a, b) => a[1].localeCompare(b[1], "id"));
  const reset = () => setShown({});

  function exportCsv() {
    const header = ["Waktu", "Pelaku", "Peran", "Aksi", "Objek", "Nama objek", "Ringkasan", "Hasil", "Perubahan"];
    const lines = rows.map((e) => [e.at, e.actorName, e.actorRole ? ROLE_LABELS[e.actorRole] : "", auditTerm(e.action), auditTerm(e.objectType), e.objectLabel, e.summary, e.outcome, (e.changes ?? []).map((c) => `${c.field}: ${c.before ?? "—"} → ${c.after ?? "—"}`).join("; ")].map((v) => csvCell(String(v))).join(","));
    const blob = new Blob([`﻿${[header.map(csvCell).join(","), ...lines].join("\r\n")}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = "audit-log-demo.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <DemoAuditReaderOnly>
      <div className="space-y-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Audit Log</h1>
            <p className="text-sm text-muted-foreground">Riwayat aktivitas pada data demo ({visible.length} peristiwa{unitOnly ? " di unit Anda" : ""}). Terpisah dari audit log produksi.</p>
          </div>
          <button type="button" onClick={exportCsv} disabled={rows.length === 0} className="inline-flex h-9 items-center gap-2 rounded-lg px-4 text-sm font-medium btn-export"><Download className="size-4" />Ekspor CSV ({rows.length})</button>
        </div>

        <div className="flex flex-wrap gap-3">
          <input list="sg-demo-audit" aria-label="Cari" className={`${field} w-64`} placeholder="Cari pelaku, objek, ringkasan…" value={q} onChange={(e) => { setQ(e.target.value); setShown({}); }} />
          <datalist id="sg-demo-audit">{Array.from(new Set(db.audit.flatMap((e) => [e.actorName, e.objectLabel, e.action]))).slice(0, 300).map((v) => <option key={v} value={v} />)}</datalist>
          <select aria-label="Saring aksi" className={field} value={action} onChange={(e) => { setAction(e.target.value); setShown({}); }}><option value="all">Semua aksi</option>{actions.map((a) => <option key={a} value={a}>{auditTerm(a)}</option>)}</select>
          <select aria-label="Saring objek" className={field} value={object} onChange={(e) => { setObject(e.target.value); setShown({}); }}><option value="all">Semua objek</option>{objects.map((o) => <option key={o} value={o}>{auditTerm(o)}</option>)}</select>
          <select aria-label="Rentang waktu" className={field} value={since} onChange={(e) => { setSince(e.target.value); reset(); }}>
            <option value="">Semua Waktu</option>
            {AUDIT_SINCE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <select aria-label="Saring peran pelaku" className={field} value={roleFilter} onChange={(e) => { setRoleFilter(e.target.value); reset(); }}>
            <option value="all">Semua peran</option>
            {ROLE_DISPLAY_ORDER.map((r) => <option key={r} value={r} data-role={r}>{ROLE_LABELS[r]}</option>)}
            <option value="unknown">Tanpa peran (sistem)</option>
          </select>
          <select aria-label="Saring pelaku" className={field} value={actor} onChange={(e) => { setActor(e.target.value); reset(); }}>
            <option value="all">Semua pelaku</option>
            {actors.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
          <input aria-label="Dari tanggal" type="date" className={field} value={from} onChange={(e) => { setFrom(e.target.value); setShown({}); }} />
          <input aria-label="Sampai tanggal" type="date" className={field} value={to} onChange={(e) => { setTo(e.target.value); setShown({}); }} />
        </div>

        <p className="text-sm text-slate-600" role="status">
          {rows.length} aktivitas ditampilkan, urut waktu terbaru. Setiap baris menyebut pengguna yang melakukannya (nama dan email); peran adalah peran pelaku <strong>saat aksi dicatat</strong> (snapshot), bukan pengganti identitas.
        </p>

        {rows.length === 0 && <p className="rounded-xl border border-dashed border-card-edge bg-card-body py-12 text-center text-muted-foreground">Tidak ada aktivitas yang sesuai.</p>}

        {rows.length > 0 && (
          <div className="overflow-hidden rounded-xl border border-card-edge bg-card-body">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-sm">
                <thead className="bg-white/60 text-xs text-slate-600">
                  <tr>{["Waktu", "Pelaku", "Aksi", "Objek dan target", "Ringkasan", "Hasil"].map((h) => <th key={h} className="px-3 py-2 text-left font-semibold">{h}</th>)}</tr>
                </thead>
                <tbody>
                  {rows.slice(0, shown.all ?? PAGE).map((e) => {
                    const system = e.actorId === "sistem";
                    const email = db.accounts.find((a) => a.userId === e.actorId)?.email;
                    const targetsAccount = ["Pengguna", "Akun"].includes(e.objectType) && e.objectId && e.objectId !== e.actorId;

                    return (
                      <tr key={e.id} className="border-t border-slate-100 align-top">
                        <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-700">{stamp(e.at)}</td>
                        <td className="px-3 py-3">
                          <p className="font-medium text-slate-900">{e.actorName}{system && <span className="ml-2 rounded-full border border-slate-300 bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-800">Sistem</span>}</p>
                          {email && <p className="break-all text-xs text-slate-600">{email}</p>}
                          <p className="text-xs text-slate-600">{e.actorRole ? `Peran saat itu: ${ROLE_LABELS[e.actorRole]}` : system ? "Proses otomatis" : "Peran saat itu tidak tercatat"}</p>
                        </td>
                        <td className="px-3 py-3">{auditTerm(e.action)}</td>
                        <td className="px-3 py-3"><p>{auditTerm(e.objectType)}</p><p className="text-xs text-slate-600">{e.objectLabel}</p>{targetsAccount && <p className="text-xs text-slate-600">Target: akun {e.objectLabel}</p>}</td>
                        <td className="px-3 py-3 text-slate-800"><p>{e.summary}</p>{e.changes && e.changes.length > 0 && <ul className="mt-1 space-y-0.5 text-xs text-slate-600">{e.changes.map((c, i) => <li key={i}>{c.field}: {c.before ?? "—"} → {c.after ?? "—"}</li>)}</ul>}</td>
                        <td className="px-3 py-3 text-xs text-emerald-800">{e.outcome}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {rows.length > (shown.all ?? PAGE) && (
              <div className="border-t border-slate-100 p-3">
                <button type="button" onClick={() => setShown((s) => ({ ...s, all: (s.all ?? PAGE) + PAGE }))} className="inline-flex h-8 items-center rounded-lg px-3 text-xs btn-neutral">
                  Tampilkan lebih banyak ({rows.length - (shown.all ?? PAGE)})
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </DemoAuditReaderOnly>
  );
}
