"use client";

import { MailPlus } from "lucide-react";
import { createButtonClass } from "@/components/ui/form-styles";
import { nodePositionsOf } from "@/domain/node-positions";
import { positionsForNode } from "@/lib/node-positions";
import * as React from "react";
import Link from "@/components/plain-link";
import { useSearchParams } from "next/navigation";

import { DemoAdminOnly } from "@/components/demo/admin-guard";
import { useDemoDb, useDemoSession } from "@/components/demo/use-demo";
import { AuditorPanel } from "@/components/users/auditor-panel";
import { useDemoAction } from "@/components/demo/use-demo-action";
import { useConfirmDialog } from "@/components/feedback/confirm-dialog";
import { deactivateWithReplacement, setAuditor, setUserActive, setUserAssignments, setUserRole, updateUserProfile } from "@/domain/commands/admin";
import { ResponsibilityHandover } from "@/components/users/responsibility-handover";
import { isEligibleManager, responsibilityBlockers } from "@/domain/policy";
import type { AppRole, DemoDb } from "@/domain/types";
import { PermissionMatrix } from "@/components/users/permission-matrix";
import { RoleHeader, useOpenSections } from "@/components/ui/role-section";
import { ROLE_LABELS } from "@/lib/auth/roles";
import { subtreeIds } from "@/domain/org-selection";
import { UnitOverview } from "@/components/users/unit-overview";
import { UnitTreeNavigator } from "@/components/users/unit-tree-navigator";
import { buildUnitOverview, scopeTitle, usersInScope, type OverviewInput } from "@/lib/users-overview";
import { ROLE_DISPLAY_ORDER, roleKey } from "@/lib/role-identity";

const field = "h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs";
const btn = "inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50";

function UserRow({ db, userId, self, run, ask, onSoleManager }: { db: DemoDb; userId: string; self: boolean; run: (cmd: Parameters<ReturnType<typeof useDemoAction>>[0], success?: string, key?: string) => void; ask: ReturnType<typeof useConfirmDialog>["ask"]; onSoleManager: (userId: string) => void }) {
  const profile = db.profiles.find((p) => p.id === userId)!;
  const account = db.accounts.find((a) => a.userId === userId);
  const invite = (db.pendingInvites ?? []).find((i) => i.userId === userId);
  const assignments = db.assignments.filter((a) => a.userId === userId);
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState(profile.fullName);
  const [no, setNo] = React.useState(profile.employeeNo ?? "");
  const [node, setNode] = React.useState("");
  const [position, setPosition] = React.useState("");

  const label = (a: { orgNodeId: string; positionId: string }) => `${db.positions.find((p) => p.id === a.positionId)?.name ?? "?"} — ${db.orgNodes.find((n) => n.id === a.orgNodeId)?.name ?? "?"}`;
  const keep = assignments.map((a) => ({ orgNodeId: a.orgNodeId, positionId: a.positionId }));
  const status = !profile.isActive ? "Nonaktif" : profile.accountStatus === "diundang" ? "Diundang" : "Aktif";

  return (
    <>
      <tr className="border-t border-slate-100 align-top">
        <td className="px-3 py-3">
          <p className="font-medium text-slate-800">{profile.fullName}{self && <span className="ml-1 text-xs text-slate-400">(Anda)</span>}</p>
          <p className="break-all font-mono text-[11px] text-slate-500">{account?.email ?? invite?.email ?? "(tanpa akun masuk)"}</p>
        </td>
        <td className="px-3 py-3">
          <select aria-label={`Peran ${profile.fullName}`} data-role={roleKey(profile.role)} className={`${field} border-(--role-edge) font-semibold text-(--role-text)`} value={profile.role} onChange={(e) => run((d, a) => setUserRole(d, a, userId, e.target.value as AppRole), `Peran ${profile.fullName} berhasil diperbarui.`, `peran:${userId}`)}>
            <option value={profile.role} data-role={profile.role}>{ROLE_LABELS[profile.role]}</option>
            {profile.role === "super_admin" ? <option value="staff">Cabut Super Admin (ikut jabatan)</option> : <option value="super_admin" data-role="super_admin">Jadikan {ROLE_LABELS.super_admin}</option>}
          </select>
          {profile.role !== "super_admin" && <p className="mt-1 text-[11px] text-slate-500">Mengikuti jabatan</p>}
        </td>
        <td className="px-3 py-3 text-xs text-slate-600">{assignments.length ? assignments.map((a) => <p key={a.id}>{a.positionLabel ?? label(a)}</p>) : <span className="text-slate-400">Tanpa penugasan</span>}</td>
        <td className="px-3 py-3"><span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${status === "Aktif" ? "bg-emerald-50 text-emerald-700" : status === "Diundang" ? "bg-amber-50 text-amber-700" : "bg-red-50 text-red-600"}`}>{status}</span></td>
        <td className="px-3 py-3">
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={`${btn} ${open ? "btn-neutral" : "btn-edit"}`} onClick={() => setOpen(!open)}>{open ? "Tutup" : "Ubah"}</button>
            <button type="button" className={`${btn} ${profile.isActive ? "btn-danger" : "btn-success"}`} disabled={self && profile.isActive} onClick={() =>
              // Penanggung jawab tunggal: tidak dapat dinonaktifkan begitu saja, tawarkan pengalihan sekaligus.
              profile.isActive
                ? responsibilityBlockers(db, userId).length > 0 ? onSoleManager(userId) : ask({
                    title: "Nonaktifkan akun ini?",
                    itemLabel: `${profile.fullName} (${account?.email ?? "tanpa akun masuk"})`,
                    warning: "Akun tidak dapat masuk dan tidak dapat dipilih pada rapat baru. Data riwayat tetap ada. Anda dapat mengaktifkannya kembali.",
                    confirmLabel: "Ya, nonaktifkan",
                    execute: () => run((d, a) => setUserActive(d, a, userId, false), `Akun ${profile.fullName} berhasil dinonaktifkan.`, `active:${userId}`),
                  })
                : run((d, a) => setUserActive(d, a, userId, true), `Akun ${profile.fullName} berhasil diaktifkan.`, `active:${userId}`)
            }>{profile.isActive ? "Nonaktifkan" : "Aktifkan"}</button>
          </div>
        </td>
      </tr>

      {open && (
        <tr className="bg-slate-50">
          <td colSpan={5} className="space-y-3 px-3 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <input aria-label="Nama lengkap" className={`${field} w-56`} value={name} onChange={(e) => setName(e.target.value)} />
              <input aria-label="NOID" className={`${field} w-32`} value={no} onChange={(e) => setNo(e.target.value)} placeholder="NOID" />
              <button type="button" className={`${btn} btn-primary`} onClick={() => run((d, a) => updateUserProfile(d, a, userId, { fullName: name, employeeNo: no }), `Profil ${name.trim() || profile.fullName} berhasil diperbarui.`, `profile:${userId}`)}>Simpan profil</button>
            </div>

            <div>
              <p className="mb-1 text-xs font-medium text-slate-600">Penugasan</p>
              <ul className="mb-2 flex flex-wrap gap-2">
                {assignments.map((a) => (
                  <li key={a.id} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs">
                    {label(a)}
                    <button type="button" aria-label={`Hapus penugasan ${label(a)}`} className="text-red-600" onClick={() =>
                      ask({
                        title: "Hapus penugasan ini?",
                        itemLabel: `${label(a)} — ${profile.fullName}`,
                        warning: "Cakupan organisasi pengguna berubah dan memengaruhi rapat yang dapat ia lihat. Tindakan tercatat di Log Aktivitas.",
                        confirmLabel: "Ya, hapus penugasan",
                        execute: () => run((d, ac) => setUserAssignments(d, ac, userId, keep.filter((k) => !(k.orgNodeId === a.orgNodeId && k.positionId === a.positionId))), "Penugasan berhasil dihapus.", `unassign:${userId}:${a.id}`),
                      })
                    }>×</button>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2">
                <select aria-label="Unit atau departemen" className={field} value={node} onChange={(e) => { setNode(e.target.value); setPosition(""); }}>
                  <option value="">Pilih unit/departemen…</option>
                  {db.orgNodes.filter((n) => n.isActive).map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
                </select>
                <select aria-label="Jabatan" className={field} value={position} onChange={(e) => setPosition(e.target.value)}>
                  <option value="">{node ? "Pilih jabatan…" : "Pilih unit lebih dulu…"}</option>
                  {positionsForNode(db.positions.filter((p) => p.isActive), nodePositionsOf(db).map((r) => ({ nodeId: r.orgNodeId, positionId: r.positionId, role: r.role })), node).map((p) => {
                    const granted = nodePositionsOf(db).find((r) => r.orgNodeId === node && r.positionId === p.id)?.role;

                    return <option key={p.id} value={p.id}>{p.name}{granted ? ` (hak akses: ${ROLE_LABELS[granted]})` : ""}</option>;
                  })}
                </select>
                <button type="button" className={`${btn} btn-create`} disabled={!node || !position} onClick={() => { run((d, ac) => setUserAssignments(d, ac, userId, [...keep, { orgNodeId: node, positionId: position }]), "Penugasan berhasil ditambahkan.", `assign:${userId}:${node}:${position}`); setNode(""); setPosition(""); }}>Tambah penugasan</button>
              </div>

              {/* Riwayat penugasan (PRD 19). Simulasi demo: di produksi riwayat harus tahan lama dan dapat dikueri. */}
              {(db.assignmentHistory ?? []).some((h) => h.userId === userId) && (
                <div className="mt-3">
                  <p className="mb-1 text-xs font-medium text-slate-600">Riwayat penugasan</p>
                  <ul className="space-y-0.5 text-xs text-slate-600">
                    {[...(db.assignmentHistory ?? [])]
                      .filter((h) => h.userId === userId)
                      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
                      .map((h) => (
                        <li key={h.id}>
                          {label(h)} · sejak {h.startedAt.slice(0, 10)} · {h.endedAt ? `berakhir ${h.endedAt.slice(0, 10)}` : "masih berlaku"}
                        </li>
                      ))}
                  </ul>
                </div>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function DemoUsersInner() {
  const db = useDemoDb();
  const session = useDemoSession();
  const act = useDemoAction();
  const confirm = useConfirmDialog();

  // Satu toast sesuai hasil sebenarnya (sukses setelah state berubah; galat bila perintah menolak).
  const run = React.useCallback(
    (cmd: Parameters<typeof act>[0], success = "Perubahan berhasil disimpan.", key?: string) => {
      act(cmd, { success, dedupeKey: key ?? success });
    },
    [act],
  );

  const initialQ = useSearchParams().get("q") ?? "";
  const [search, setSearch] = React.useState(initialQ);
  const [roleFilter, setRoleFilter] = React.useState("all");
  const [unitFilter, setUnitFilter] = React.useState("all");
  // Tampilan awal per unit (sama dengan Produksi): null = pilih unit dahulu; daftar hanya memuat pilihan itu.
  const [scope, setScope] = React.useState<string | null>(null);
  const sections = useOpenSections(() => true);
  const [handover, setHandover] = React.useState<string | null>(null);

  if (!db || !session) return null;

  const blockers = handover ? responsibilityBlockers(db, handover).map((m) => ({ meetingId: m.id, candidates: db.profiles.filter((p) => p.id !== handover && isEligibleManager(db, p.id, m)).map((p) => ({ id: p.id, name: p.fullName })) })) : [];

  const overviewInput: OverviewInput = {
    nodes: db.orgNodes.map((n) => ({ id: n.id, parentId: n.parentId, kind: n.kind, name: n.name, code: n.code, isActive: n.isActive })),
    users: db.profiles.map((p) => ({ id: p.id, name: p.fullName, role: p.role, status: !p.isActive ? "Nonaktif" : p.accountStatus === "diundang" ? "Diundang" : "Aktif", assignments: db.assignments.filter((a) => a.userId === p.id).map((a) => ({ orgNodeId: a.orgNodeId, positionId: a.positionId })) })),
    positionNames: new Map(db.positions.map((p) => [p.id, p.name])),
    scopes: (db.adminScopes ?? []).map((x) => ({ userId: x.userId, nodeId: x.orgNodeId })),
  };
  const scopeName = scope ? scopeTitle(overviewInput, scope) : null;
  const scopeIds = scope && scopeName ? new Set(usersInScope(overviewInput, scope).map((u) => u.id)) : null;
  const keyword = search.trim().toLowerCase();
  const unitScope = unitFilter === "all" ? null : subtreeIds(db.orgNodes, unitFilter);
  const matches = db.profiles.filter((p) => {
    const email = (db.accounts.find((a) => a.userId === p.id)?.email ?? "").toLowerCase();
    const inUnit = (!unitScope || db.assignments.some((a) => a.userId === p.id && unitScope.has(a.orgNodeId))) && (!scopeIds || scopeIds.has(p.id));

    return (!keyword || `${p.fullName} ${email} ${p.employeeNo ?? ""}`.toLowerCase().includes(keyword)) && (roleFilter === "all" || p.role === roleFilter) && inUnit;
  });
  const filtersActive = !!keyword || roleFilter !== "all" || unitFilter !== "all";
  const membersOf = (rk: string) => matches.filter((p) => roleKey(p.role) === rk);
  const sectionRoles = [...ROLE_DISPLAY_ORDER, "unknown" as const].filter((rk) => membersOf(rk).length > 0 || (!filtersActive && !scopeName && rk !== "unknown"));

  if (!scopeName && !keyword) {
    return (
      <DemoAdminOnly>
        <div className="space-y-6">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Pengguna &amp; Hak Akses</h1>
              <p className="text-sm text-muted-foreground">Klik sebuah unit pada pohon untuk melihat nama dan jabatan penggunanya. Daftar hanya memuat unit yang dipilih supaya tidak tercampur.</p>
            </div>
            <Link href="/demo/users/invite" className={createButtonClass}><MailPlus className="size-4" aria-hidden="true" />Undang Pengguna</Link>
          </div>
          <input aria-label="Cari pengguna di semua unit" type="search" placeholder="Cari nama, email, NOID di semua unit…" value={search} onChange={(e) => setSearch(e.target.value)} className="h-9 w-full max-w-md rounded-lg border border-slate-200 bg-white px-3 text-sm" />
          <UnitTreeNavigator input={overviewInput} onSelect={(id) => setScope(id)} />
          <UnitOverview cards={buildUnitOverview(overviewInput).filter((c) => c.kind === "super_admin" || c.kind === "belum")} onSelect={(card) => setScope(card.key)} />
        </div>
      </DemoAdminOnly>
    );
  }

  return (
    <DemoAdminOnly>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <button type="button" onClick={() => { setScope(null); setSearch(""); setUnitFilter("all"); setRoleFilter("all"); }} className="font-medium text-blue-700 hover:underline">← Semua unit</button>
          {scopeName ? <span className="rounded-lg bg-slate-100 px-3 py-1 font-semibold text-slate-800">{scopeName} · {scopeIds?.size ?? 0} akun</span> : <span className="text-slate-500">Hasil pencarian di semua unit</span>}
        </div>
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Pengguna &amp; Hak Akses</h1>
            <p className="text-sm text-muted-foreground">Pengguna pada data demo. Perubahan peran dan penugasan langsung memengaruhi apa yang dapat dilihat pengguna.</p>
          </div>
          <Link href="/demo/users/invite" className={createButtonClass}><MailPlus className="size-4" aria-hidden="true" />Undang Pengguna</Link>
        </div>

        {handover && blockers.length > 0 && (
          <ResponsibilityHandover
            userName={db.profiles.find((p) => p.id === handover)?.fullName ?? ""}
            blockers={blockers}
            onCancel={() => setHandover(null)}
            onConfirm={(replacements) => {
              if (act((d, a) => deactivateWithReplacement(d, a, handover, replacements), { success: "Akun berhasil dinonaktifkan dan tanggung jawab rapat dialihkan.", dedupeKey: `recover:${handover}` }).ok) setHandover(null);
            }}
          />
        )}

        <div className="overflow-hidden rounded-xl border border-card-edge bg-card-body shadow-sm">
          <div className="flex flex-wrap gap-3 border-b bg-card-toolbar p-4">
            <input list="sg-demo-users" aria-label="Cari pengguna" placeholder="Cari nama, email, NOID..." value={search} onChange={(e) => setSearch(e.target.value)} className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm sm:w-72" />
            <datalist id="sg-demo-users">{db.profiles.flatMap((p) => [p.fullName, db.accounts.find((a) => a.userId === p.id)?.email ?? ""]).filter(Boolean).map((v) => <option key={v} value={v} />)}</datalist>
            <select aria-label="Saring peran" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm">
              <option value="all">Semua Peran</option>
              {ROLE_DISPLAY_ORDER.map((r) => <option key={r} value={r} data-role={r}>{ROLE_LABELS[r]}</option>)}
            </select>
            <select aria-label="Saring unit atau departemen" value={unitFilter} onChange={(e) => setUnitFilter(e.target.value)} className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm">
              <option value="all">Semua Unit/Departemen</option>
              {db.orgNodes.filter((n) => n.isActive && n.kind !== "grup").map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="px-3 py-3 text-left font-semibold">Pengguna</th>
                  <th className="px-3 py-3 text-left font-semibold">Peran</th>
                  <th className="px-3 py-3 text-left font-semibold">Penugasan</th>
                  <th className="px-3 py-3 text-left font-semibold">Status</th>
                  <th className="px-3 py-3 text-left font-semibold">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {sectionRoles.map((rk) => (
                  <React.Fragment key={rk}>
                    <tr data-role={rk}>
                      <td colSpan={5} className="p-0">
                        <RoleHeader role={rk} count={membersOf(rk).length} open={sections.isOpen(rk)} onToggle={() => sections.toggle(rk)} id={`users-role-${rk}`} />
                      </td>
                    </tr>
                    {sections.isOpen(rk) && membersOf(rk).length === 0 && (
                      <tr><td colSpan={5} className="px-3 py-3 text-sm text-muted-foreground">Tidak ada pengguna dengan peran ini.</td></tr>
                    )}
                    {sections.isOpen(rk) && membersOf(rk).map((p) => <UserRow key={p.id} db={db} userId={p.id} self={p.id === session.profile.id} run={run} ask={confirm.ask} onSoleManager={setHandover} />)}
                  </React.Fragment>
                ))}
                {matches.length === 0 && (
                  <tr><td colSpan={5} className="py-10 text-center text-muted-foreground">Tidak ada pengguna yang sesuai dengan saringan.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="border-t bg-slate-50/70 px-4 py-2.5 text-xs text-muted-foreground">Menampilkan {matches.length} dari {db.profiles.length} pengguna</div>
        </div>

        <div className="overflow-hidden rounded-xl border border-card-edge bg-card-body shadow-sm">
          <div className="bg-(--identity-soft) px-4 py-3 text-(--identity-strong)">
            <h2 className="text-base font-medium">Hak Akses per Peran</h2>
            <p className="text-xs opacity-85">Referensi hanya-baca; dikelompokkan menurut peran.</p>
          </div>
          <div className="p-4"><PermissionMatrix /></div>
        </div>
      </div>
      {/* Penugasan Auditor (PRD §13), sama dengan Produksi. */}
      <AuditorPanel
        auditors={(db.auditViewers ?? []).map((v) => ({ id: v.userId, name: db.profiles.find((p) => p.id === v.userId)?.fullName ?? v.userId }))}
        candidates={db.profiles.filter((p) => p.isActive && p.role !== "super_admin").map((p) => ({ id: p.id, name: p.fullName }))}
        onSet={async (userId, on) => {
          const result = act((d, a) => setAuditor(d, a, userId, on), { success: on ? "Penugasan Auditor berhasil diberikan." : "Penugasan Auditor berhasil dicabut.", dedupeKey: `auditor:${userId}:${on}` });

          return result.ok ? { ok: true } : { ok: false, error: result.error.message };
        }}
      />
      {confirm.dialog}
    </DemoAdminOnly>
  );
}

export default function DemoUsersPage() {
  // useSearchParams (kata kunci dari pencarian global) memerlukan batas Suspense saat build.
  return (
    <React.Suspense fallback={null}>
      <DemoUsersInner />
    </React.Suspense>
  );
}
