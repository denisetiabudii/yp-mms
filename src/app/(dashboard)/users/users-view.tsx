"use client";

import * as React from "react";
import { accountLabel } from "@/lib/account-label";
import Link from "next/link";
import { MailPlus, Pencil, Plus, ShieldCheck, Trash2, UserCheck, UserX, Users } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { PermissionMatrix } from "@/components/users/permission-matrix";
import { RoleHeader, useOpenSections } from "@/components/ui/role-section";
import { nextSort, paginate, sortRows, type SortState } from "@/lib/data-table";
import { ROLE_DISPLAY_ORDER, roleKey } from "@/lib/role-identity";
import { useToast } from "@/components/feedback/toast-provider";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SuggestSearch } from "@/components/ui/suggest-search";
import { rankSuggestions } from "@/lib/suggest";
import { Input } from "@/components/ui/input";
import { ROLE_LABELS, type AppRole } from "@/lib/auth/roles";
import { normalizeName } from "@/lib/org-validation";
import { positionsForNode, type NodePositionRow } from "@/lib/node-positions";
import { formatDateTime } from "@/lib/dates";
import {
  MAX_ASSIGNMENTS,
  validateAssignmentItems,
  validateDeleteConfirmation,
  validateUserProfile,
  type NodeOption,
  type UserStatus,
} from "@/lib/users-db";

import {
  askHandoverAction,
  deleteUserAction,
  openWorkAction,
  resetMfaAction,
  deactivateWithReplacementAction,
  responsibilityBlockersAction,
  setUserActiveAction,
  setUserAssignmentsAction,
  updateUserProfileAction,
  updateUserRoleAction,
  type ActionResult,
} from "./actions";
import { resendInviteAction } from "./invite/actions";
import { pendingPrimaryButton as primaryButton, pendingSecondaryButton as secondaryButton } from "@/components/ui/form-styles";
import { disablableFilterClass as selectClass } from "@/components/ui/form-styles";
import { ResponsibilityHandover, type HandoverBlocker } from "@/components/users/responsibility-handover";
import { DeleteGuide, type OpenWork } from "@/components/users/delete-guide";

export type UserVM = {
  id: string;
  name: string;
  email: string;
  employeeNo: string;
  role: AppRole;
  status: UserStatus;
  lastLogin: string | null;
  assignments: { orgNodeId: string; positionId: string }[];
  /** Riwayat penugasan (PRD 19); kosong bila belum dicatat. */
  history?: { id: string; orgNodeId: string; positionId: string; startedAt: string; endedAt: string | null }[];
};

type PositionOption = { id: string; name: string; active: boolean };
type SortKey = "name" | "role" | "last";
type ColumnKey = "role" | "assignment" | "status";

const COLUMNS: { key: ColumnKey; label: string }[] = [
  { key: "role", label: "Peran" },
  { key: "assignment", label: "Penugasan" },
  { key: "status", label: "Status / terakhir masuk" },
];
const PAGE_SIZES = [10, 25, 50] as const;

const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "?";

type DraftItem = { key: number; orgNodeId: string; positionId: string };
type Draft = { name: string; employeeNo: string; items: DraftItem[] };

const statusStyles: Record<UserStatus, string> = {
  Aktif: "border-emerald-200 bg-emerald-100 text-emerald-700",
  Diundang: "border-amber-200 bg-amber-100 text-amber-700",
  Nonaktif: "border-slate-200 bg-slate-100 text-slate-600",
};

const STATUSES: UserStatus[] = ["Aktif", "Diundang", "Nonaktif"];

export function UsersView({
  initialSearch = "",
  users,
  nodeOptions,
  positions,
  nodePositions = null,
  groupAdmin = true,
  scoped = false,
  selfId,
  recentlyActive,
  adminScopes = {},
}: {
  /** Unit cakupan tiap Super Admin Unit; Super Admin tanpa isian = Super Admin Grup. */
  adminScopes?: Record<string, string>;
  /** Akun aktif yang masuk dalam 30 hari terakhir. */
  recentlyActive: number;
  /** Kata kunci dari pencarian header. */
  initialSearch?: string;
  users: UserVM[];
  nodeOptions: NodeOption[];
  positions: PositionOption[];
  /** Jabatan yang tersedia per node (Tahap A); null bila belum diaktifkan di database. */
  nodePositions?: NodePositionRow[] | null;
  /** Super Admin Unit tidak mengubah role (Super Admin) akun. */
  groupAdmin?: boolean;
  /** Daftar sudah dibatasi pada satu unit (tampilan awal per unit): bagian peran yang kosong disembunyikan. */
  scoped?: boolean;
  selfId: string;
}) {
  const [pending, startTransition] = React.useTransition();
  const draftKey = React.useRef(1);

  const [search, setSearch] = React.useState(initialSearch);
  const [role, setRole] = React.useState("all");
  const [unit, setUnit] = React.useState("all");
  const [status, setStatus] = React.useState("all");
  const [confirmId, setConfirmId] = React.useState<string | null>(null);
  const toast = useToast();
  const [cooldownIds, setCooldownIds] = React.useState<string[]>([]);
  const [deleteId, setDeleteId] = React.useState<string | null>(null);
  const [deleteTyped, setDeleteTyped] = React.useState("");

  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState<Draft | null>(null);
  const [draftError, setDraftError] = React.useState("");

  const nodeById = new Map(nodeOptions.map((n) => [n.id, n]));
  const positionById = new Map(positions.map((p) => [p.id, p]));
  const unitOptions = nodeOptions.filter((n) => n.kind === "unit");

  const keyword = search.trim().toLowerCase();
  const sections = useOpenSections(() => true);
  const [grouped, setGrouped] = React.useState(false);
  const [sort, setSort] = React.useState<SortState<SortKey>>(null);
  const [size, setSize] = React.useState<number>(PAGE_SIZES[0]);
  const [hiddenColumns, setHiddenColumns] = React.useState<ColumnKey[]>([]);
  const shows = (key: ColumnKey) => !hiddenColumns.includes(key);
  const columnCount = 2 + COLUMNS.filter((c) => shows(c.key)).length;
  // Halaman kembali ke awal bila saringan, urutan, atau jumlah baris berubah.
  const viewKey = [search, role, unit, status, sort?.key, sort?.desc, size].join("|");
  const [paging, setPaging] = React.useState({ key: viewKey, page: 1 });

  const filtered = users.filter((user) => {
    const haystack = [user.name, user.email, user.employeeNo].join(" ").toLowerCase();
    const inUnit =
      unit === "all" ||
      user.assignments.some((a) => {
        const node = nodeById.get(a.orgNodeId);

        return unit === "grup" ? node?.kind === "grup" : node?.unitId === unit;
      });

    return (
      (!keyword || haystack.includes(keyword)) &&
      (role === "all" || user.role === role) &&
      inUnit &&
      (status === "all" || user.status === status)
    );
  });

  const count = (s: UserStatus) => users.filter((u) => u.status === s).length;

  const filtersActive = !!keyword || role !== "all" || unit !== "all" || status !== "all";
  const sorted = sortRows(filtered, sort, (u, key) => (key === "name" ? u.name : key === "role" ? ROLE_DISPLAY_ORDER.indexOf(u.role) : u.lastLogin));
  const view = paginate(sorted, paging.key === viewKey ? paging.page : 1, size);
  const goTo = (page: number) => setPaging({ key: viewKey, page });
  const membersOf = (rk: string) => sorted.filter((u) => roleKey(u.role) === rk);
  // Tanpa filter: semua role tampil (termasuk yang kosong). Dengan filter: hanya role yang punya hasil.
  const sectionRoles = [...ROLE_DISPLAY_ORDER, "unknown" as const].filter((rk) => membersOf(rk).length > 0 || (!filtersActive && !scoped && rk !== "unknown"));

  /** Jalankan Server Action; hasilnya dimuat ulang dari server lewat revalidatePath. */
  function run(action: () => Promise<ActionResult>, onSuccess: () => void, onError: (message: string) => void) {
    if (pending) return;

    startTransition(async () => {
      const result = await action();

      if (result.ok) onSuccess();
      else onError(result.error);
    });
  }

  function changeRole(user: UserVM, next: AppRole) {
    if (next === user.role) return;
    // Menjadi Super Admin melepas semua jabatan: minta penegasan dulu.
    if (next === "super_admin" && promoteId !== user.id) return setPromoteId(user.id);
    setPromoteId(null);

    run(
      () => updateUserRoleAction(user.id, next),
      () => toast.success(`Peran ${user.name} diubah menjadi ${ROLE_LABELS[next]}.`),
      (message) => toast.error(`Peran ${user.name} tidak diubah. ${message}`),
    );
  }

  const [handover, setHandover] = React.useState<{ user: UserVM; blockers: HandoverBlocker[] } | null>(null);

  /** Bila penonaktifan ditolak karena akun ini penanggung jawab tunggal, tawarkan pengalihan sekaligus. */
  async function offerHandover(user: UserVM) {
    const found = await responsibilityBlockersAction(user.id);

    if (found.ok && found.blockers.length > 0) {
      setHandover({ user, blockers: found.blockers.map((b) => ({ meetingId: b.meetingId, candidates: b.candidateIds.map((id) => {
        const found = users.find((u) => u.id === id);
        const first = found?.assignments[0];

        return { id, name: found ? accountLabel(found.name, first ? `${positionById.get(first.positionId)?.name ?? ""} ${nodeById.get(first.orgNodeId)?.label ?? ""}` : "") : id.slice(0, 8) };
      }) })) });
    }
  }

  function recover(user: UserVM, replacements: { meetingId: string; userId: string }[]) {
    run(
      () => deactivateWithReplacementAction(user.id, replacements),
      () => {
        setHandover(null);
        toast.success(`${user.name} dinonaktifkan dan tanggung jawab rapat dialihkan.`);
      },
      (message) => toast.error(`${user.name} tidak dinonaktifkan. ${message}`),
    );
  }

  function setActive(user: UserVM, active: boolean) {
    setConfirmId(null);
    setHandover(null);

    run(
      () => setUserActiveAction(user.id, active),
      () =>
        toast.success(
          active
            ? `${user.name} diaktifkan kembali.`
            : `${user.name} dinonaktifkan. Ia tidak dapat masuk lagi, tetapi riwayatnya tetap tersimpan.`,
        ),
      (message) => {
        toast.error(`${user.name} tidak ${active ? "diaktifkan" : "dinonaktifkan"}. ${message}`);
        if (!active) void offerHandover(user);
      },
    );
  }

  /** Setiap kirim ulang benar-benar mengirim email baru (kuota email terbatas), jadi diberi jeda 30 detik. */
  function resendInvite(user: UserVM) {
    run(
      () => resendInviteAction(user.id),
      () => {
        toast.success(`Undangan dikirim ulang ke ${user.email}. Pengguna perlu membuka email terbaru.`);
        setCooldownIds((current) => [...current, user.id]);
        setTimeout(() => setCooldownIds((current) => current.filter((id) => id !== user.id)), 30_000);
      },
      (message) => toast.error(`Undangan ke ${user.email} tidak terkirim. ${message}`),
    );
  }

  function resetTwoStep(user: UserVM) {
    if (!window.confirm(`Atur ulang verifikasi 2 langkah untuk ${user.name}? Ia akan masuk hanya dengan kata sandi sampai memasangnya lagi.`)) return;

    run(
      () => resetMfaAction(user.id),
      () => toast.success(`Verifikasi 2 langkah ${user.name} sudah diatur ulang.`),
      (message) => toast.error(`Verifikasi 2 langkah ${user.name} tidak diubah. ${message}`),
    );
  }

  /** Pekerjaan yang masih berjalan atas akun yang akan dihapus; null = sedang diperiksa atau tidak dapat dibaca. */
  const [openWork, setOpenWork] = React.useState<OpenWork[] | null>(null);
  const scopeLabel = (id: string) => (adminScopes[id] ? `Super Admin Unit · ${nodeById.get(adminScopes[id])?.label ?? "unit"}` : "Super Admin Grup · seluruh organisasi");
  const [promoteId, setPromoteId] = React.useState<string | null>(null);

  const loadOpenWork = (id: string) => void openWorkAction(id).then((r) => setOpenWork(r.ok ? r.work : null));

  function askDelete(user: UserVM) {
    setOpenWork(null);
    if (groupAdmin) loadOpenWork(user.id);
    setConfirmId(null);
    setEditingId(null);
    setDraft(null);
    setDeleteId(user.id);
    setDeleteTyped("");
  }

  function cancelDelete() {
    setDeleteId(null);
    setDeleteTyped("");
  }

  function confirmDelete(user: UserVM) {
    let archived = false;

    run(
      async () => {
        const result = await deleteUserAction(user.id, deleteTyped);

        if (result.ok) archived = result.archived === true;
        else if (result.handover) loadOpenWork(user.id);

        return result;
      },
      () => {
        toast.success(archived ? `Akun ${user.name} dihapus. Namanya tetap tercatat pada riwayat lama, dan emailnya dapat diundang lagi.` : `Akun ${user.name} dihapus permanen dan tercatat di audit log.`);
        cancelDelete();
      },
      (message) => toast.error(`Akun ${user.name} tidak dihapus. ${message}`),
    );
  }

  function askHandover(user: UserVM) {
    run(
      () => askHandoverAction(user.id),
      () => toast.success(`${user.name} diberi tahu untuk menyelesaikan atau menyerahkan pekerjaannya.`),
      (message) => toast.error(message),
    );
  }

  function startEdit(user: UserVM) {
    setEditingId(user.id);
    setDraftError("");
    setConfirmId(null);
    setDraft({
      name: user.name,
      employeeNo: user.employeeNo,
      items: user.assignments.map((a) => ({ key: draftKey.current++, orgNodeId: a.orgNodeId, positionId: a.positionId })),
    });
  }

  function cancelEdit() {
    setEditingId(null);
    setDraft(null);
    setDraftError("");
  }

  function updateItem(key: number, patch: Partial<DraftItem>) {
    setDraft((current) =>
      current ? { ...current, items: current.items.map((i) => (i.key === key ? { ...i, ...patch } : i)) } : current,
    );
    setDraftError("");
  }

  function saveEdit(user: UserVM) {
    if (!draft) return;

    const profileProblem = validateUserProfile(draft.name, draft.employeeNo);

    if (profileProblem) return setDraftError(profileProblem);
    if (draft.items.some((i) => !i.orgNodeId || !i.positionId)) {
      return setDraftError("Setiap penugasan wajib memiliki unit dan jabatan.");
    }

    const items = draft.items.map((i) => ({ org_node_id: i.orgNodeId, position_id: i.positionId }));
    const itemsProblem = validateAssignmentItems(items);

    if (itemsProblem) return setDraftError(itemsProblem);

    const sig = (list: { org_node_id: string; position_id: string }[]) =>
      JSON.stringify(list.map((i) => `${i.org_node_id}|${i.position_id}`).sort());
    const before = user.assignments.map((a) => ({ org_node_id: a.orgNodeId, position_id: a.positionId }));

    const profileChanged = normalizeName(draft.name) !== user.name || draft.employeeNo.trim() !== user.employeeNo;
    const assignmentsChanged = sig(items) !== sig(before);

    if (!profileChanged && !assignmentsChanged) return setDraftError("Belum ada perubahan untuk disimpan.");

    startTransition(async () => {
      if (profileChanged) {
        const result = await updateUserProfileAction(user.id, draft.name, draft.employeeNo);

        if (!result.ok) return setDraftError(result.error);
      }

      if (assignmentsChanged) {
        const result = await setUserAssignmentsAction(user.id, items);

        if (!result.ok) {
          return setDraftError(profileChanged ? `Profil tersimpan, tetapi penugasan gagal: ${result.error}` : result.error);
        }
      }

      toast.success(`Data ${normalizeName(draft.name)} diperbarui.`);
      cancelEdit();
    });
  }

  const suggest = (q: string) => rankSuggestions(users, q, (u) => ({ key: u.id, title: u.name, subtitle: `${u.email}${u.employeeNo ? ` · ${u.employeeNo}` : ""}`, value: u.name }));

  const summary = [
    { label: "Total Pengguna", value: users.length, icon: Users, color: "text-blue-600", bg: "bg-blue-50" },
    { label: "Aktif", value: count("Aktif"), icon: UserCheck, color: "text-emerald-600", bg: "bg-emerald-50" },
    { label: "Adopsi Pengguna (aktif ÷ diundang)", value: count("Aktif") + count("Diundang") ? `${Math.round((count("Aktif") / (count("Aktif") + count("Diundang"))) * 100)}%` : "—", icon: UserCheck, color: "text-teal-600", bg: "bg-teal-50" },
    { label: "Menunggu Undangan", value: count("Diundang"), icon: MailPlus, color: "text-amber-600", bg: "bg-amber-50" },
    { label: "Nonaktif", value: count("Nonaktif"), icon: UserX, color: "text-slate-600", bg: "bg-slate-100" },
    { label: "Masuk 30 Hari Terakhir", value: count("Aktif") ? `${Math.round((recentlyActive / count("Aktif")) * 100)}%` : "—", icon: UserCheck, color: "text-indigo-600", bg: "bg-indigo-50" },
  ];

  /** Satu baris pengguna beserta baris hapus/ubah yang terbuka di bawahnya (dipakai tampilan daftar maupun per peran). */
  const renderUser = (user: UserVM) => {
                  const isSelf = user.id === selfId;
                  const editing = editingId === user.id && draft;

                  return (
                    <React.Fragment key={user.id}>
                      <tr className="border-t border-slate-100 align-top transition hover:bg-(--identity-soft)">
                        <td className="px-3 py-3">
                          <div className="flex items-start gap-3">
                            <span aria-hidden="true" data-role={roleKey(user.role)} className="flex size-9 shrink-0 items-center justify-center rounded-full border border-(--role-edge) bg-(--role-soft) text-xs font-bold text-(--role-text)">{initials(user.name)}</span>
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-800">
                                {user.name}
                                {isSelf && <span className="ml-2 text-xs font-normal text-blue-600">(Anda)</span>}
                              </p>
                              <p className="max-w-52 truncate text-xs text-muted-foreground" title={user.email}>{user.email}</p>
                              {user.employeeNo && <p className="text-xs text-slate-500">NOID {user.employeeNo}</p>}
                            </div>
                          </div>
                        </td>

                        {shows("role") && (<td className="px-3 py-3">
                          <select
                            aria-label={`Peran ${user.name}`}
                            value={user.role}
                            onChange={(e) => changeRole(user, e.target.value as AppRole)}
                            disabled={pending || isSelf || user.status === "Nonaktif" || !groupAdmin}
                            title={isSelf ? "Tidak dapat mengubah peran akun sendiri" : undefined}
                            data-role={roleKey(user.role)}
                            className={`${selectClass} h-8 border-(--role-edge) text-xs font-semibold text-(--role-text)`}
                          >
                            <option value={user.role} data-role={user.role}>{ROLE_LABELS[user.role]}</option>
                            {user.role === "super_admin"
                              ? <option value="staff">Cabut Super Admin (ikut jabatan)</option>
                              : <option value="super_admin" data-role="super_admin">Jadikan {ROLE_LABELS.super_admin}</option>}
                          </select>
                          {user.role !== "super_admin" && <p className="mt-1 text-[11px] text-slate-500">Mengikuti jabatan</p>}
                          {promoteId === user.id && (
                            <div role="alertdialog" aria-label={`Jadikan ${user.name} Super Admin`} className="mt-2 max-w-56 space-y-1.5 rounded-lg border border-amber-300 bg-amber-50 p-2 text-[11px] text-amber-900">
                              <p>Semua jabatan dan penunjukan {user.name} akan <strong>dilepas</strong>.</p>
                              <div className="flex gap-1.5">
                                <button type="button" onClick={() => changeRole(user, "super_admin")} disabled={pending} className="h-7 rounded-md px-2.5 text-xs font-medium disabled:opacity-60 btn-primary">Lanjutkan</button>
                                <button type="button" onClick={() => setPromoteId(null)} className="h-7 rounded-md border px-2.5 text-xs font-medium btn-neutral">Batal</button>
                              </div>
                            </div>
                          )}
                          {user.role === "super_admin" && (
                            <p className="mt-1 flex items-center gap-1 text-[11px] text-amber-700">
                              <ShieldCheck className="size-3" />
                              {adminScopes[user.id] ? "Terbatas pada unitnya" : "Akses penuh"}
                            </p>
                          )}
                        </td>)}

                        {shows("assignment") && (<td className="px-3 py-3">
                          {user.role === "super_admin" ? (
                            <p className="text-xs font-medium text-slate-700">{scopeLabel(user.id)}</p>
                          ) : user.assignments.length === 0 ? (
                            <p className="text-xs text-amber-700">Belum ada penugasan</p>
                          ) : (
                            <ul className="space-y-1 text-xs text-slate-600">
                              {user.assignments.map((a) => (
                                <li key={`${a.orgNodeId}-${a.positionId}`}>
                                  <span className="font-medium text-slate-700">{positionById.get(a.positionId)?.name ?? "—"}</span>
                                  {" · "}
                                  {nodeById.get(a.orgNodeId)?.label ?? "—"}
                                  {nodeById.get(a.orgNodeId)?.active === false && <span className="text-slate-400"> (nonaktif)</span>}
                                </li>
                              ))}
                            </ul>
                          )}
                        </td>)}

                        {shows("status") && (<td className="px-3 py-3">
                          <Badge variant="outline" className={statusStyles[user.status]}>{user.status}</Badge>
                          <p className="mt-2 text-xs text-slate-600">{user.lastLogin ? formatDateTime(user.lastLogin) : "Belum pernah masuk"}</p>
                        </td>)}

                        <td className="px-3 py-3">
                          <div className="flex flex-nowrap items-start justify-end gap-1.5 whitespace-nowrap">
                            <button type="button" onClick={() => startEdit(user)} disabled={pending} className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition disabled:opacity-60 btn-edit">
                              <Pencil className="size-3.5" />
                              Ubah
                            </button>

{user.status === "Diundang" && (
  <button
    type="button"
    onClick={() => resendInvite(user)}
    disabled={pending || cooldownIds.includes(user.id)}
    title="Mengirim email undangan baru"
    className="h-8 rounded-lg border px-3 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-60 btn-primary"
  >
    {cooldownIds.includes(user.id)
      ? "Terkirim (tunggu 30 dtk)"
      : "Kirim ulang"}
  </button>
)}

                            {confirmId === user.id ? (
                              <div className="flex flex-col items-center gap-1.5">
                                <p className="text-xs text-slate-600">Nonaktifkan {user.name}?</p>
                                <div className="flex gap-1.5">
                                  <button type="button" onClick={() => setActive(user, false)} disabled={pending} className="h-7 rounded-md px-2.5 text-xs font-medium disabled:opacity-60 btn-danger">Ya</button>
                                  <button type="button" onClick={() => setConfirmId(null)} className="h-7 rounded-md border px-2.5 text-xs font-medium btn-neutral">Batal</button>
                                </div>
                              </div>
                            ) : user.status === "Nonaktif" ? (
                              <button type="button" onClick={() => setActive(user, true)} disabled={pending} className="h-8 rounded-lg border px-3 text-xs font-medium transition disabled:opacity-60 btn-success">Aktifkan</button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmId(user.id)}
                                disabled={pending || isSelf}
                                title={isSelf ? "Tidak dapat menonaktifkan akun sendiri" : undefined}
                                className="h-8 rounded-lg border px-3 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50 btn-danger"
                              >
                                Nonaktifkan
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => askDelete(user)}
                              disabled={pending || isSelf}
                              title={isSelf ? "Tidak dapat menghapus akun sendiri" : "Hapus akun permanen"}
                              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-40 btn-danger"
                            >
                              <Trash2 className="size-3.5" />
                              Hapus
                            </button>
                          </div>
                        </td>
                      </tr>

                      {deleteId === user.id && (
                        <tr className="bg-red-50/60">
                          <td colSpan={columnCount} className="px-5 py-5">
                            <form
                              onSubmit={(event) => {
                                event.preventDefault();
                                if (validateDeleteConfirmation(user.email || user.name, deleteTyped)) confirmDelete(user);
                              }}
                              noValidate
                              className="max-w-2xl space-y-3"
                              aria-label={`Hapus akun ${user.name}`}
                            >
                              <p className="text-sm font-semibold text-red-800">Hapus akun {user.name} secara permanen?</p>

                              {groupAdmin && <DeleteGuide name={user.name} work={openWork} pending={pending} onAsk={() => askHandover(user)} />}

                              <ul className="list-disc space-y-1 pl-5 text-xs leading-5 text-red-800">
                                <li>Akun, akses masuk, dan penugasannya dihapus dan <strong>tidak dapat dikembalikan</strong>.</li>
                                <li>Penghapusan tercatat di Audit Log (siapa, kapan, dan email yang dihapus).</li>
                                <li>
                                  Bila akun punya riwayat (rapat, notulen, atau tugas), login dan emailnya dicabut tetapi <strong>namanya tetap tercatat</strong> pada riwayat lama.
                                </li>
                                <li>Pekerjaan yang masih berjalan harus diselesaikan atau diserahkan lebih dulu.</li>
                              </ul>

                              <div className="space-y-1.5">
                                <label htmlFor={`delete-confirm-${user.id}`} className="text-sm font-medium text-slate-700">
                                  Ketik <span className="rounded bg-white px-1.5 py-0.5 font-mono text-xs text-red-700">{user.email || user.name}</span> untuk mengonfirmasi
                                </label>
                                <Input
                                  id={`delete-confirm-${user.id}`}
                                  value={deleteTyped}
                                  onChange={(e) => setDeleteTyped(e.target.value)}
                                  autoComplete="off"
                                  autoCapitalize="none"
                                  spellCheck={false}
                                  autoFocus
                                />
                              </div>

                              <div className="flex flex-wrap gap-2">
                                <button
                                  type="submit"
                                  disabled={pending || !validateDeleteConfirmation(user.email || user.name, deleteTyped)}
                                  className="inline-flex h-9 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium transition focus:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50 btn-danger"
                                >
                                  <Trash2 className="size-4" />
                                  {pending ? "Menghapus…" : "Hapus permanen"}
                                </button>

                                {user.status !== "Nonaktif" && !isSelf && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      cancelDelete();
                                      setConfirmId(user.id);
                                    }}
                                    className={`${secondaryButton} btn-danger`}
                                  >
                                    Nonaktifkan saja
                                  </button>
                                )}

                                <button type="button" onClick={cancelDelete} disabled={pending} className={`${secondaryButton} btn-neutral`}>Batal</button>
                              </div>
                            </form>
                          </td>
                        </tr>
                      )}

                      {editing && draft && (
                        <tr className="bg-blue-50/40">
                          <td colSpan={columnCount} className="px-5 py-5">
                            <form
                              onSubmit={(event) => {
                                event.preventDefault();
                                saveEdit(user);
                              }}
                              noValidate
                              className="space-y-4"
                              aria-label={`Ubah data ${user.name}`}
                            >
                              <div className="grid gap-4 sm:grid-cols-2">
                                <div className="space-y-1.5">
                                  <label htmlFor="edit-name" className="text-sm font-medium text-slate-700">Nama lengkap</label>
                                  <Input id="edit-name" value={draft.name} onChange={(e) => { setDraft({ ...draft, name: e.target.value }); setDraftError(""); }} maxLength={120} />
                                </div>
                                <div className="space-y-1.5">
                                  <label htmlFor="edit-no" className="text-sm font-medium text-slate-700">NOID</label>
                                  <Input id="edit-no" value={draft.employeeNo} onChange={(e) => { setDraft({ ...draft, employeeNo: e.target.value }); setDraftError(""); }} maxLength={30} />
                                </div>
                              </div>

                              {user.role === "super_admin" ? (
                                <p role="note" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">{scopeLabel(user.id)}. Akun Super Admin tidak memegang jabatan; cakupannya diatur di halaman Organisasi.</p>
                              ) : (
                              <fieldset className="space-y-2">
                                <legend className="text-sm font-medium text-slate-700">Penugasan</legend>

                                {draft.items.map((item, index) => (
                                  <div key={item.key} className="grid gap-2 sm:grid-cols-[1fr_14rem_2.25rem] sm:items-center">
                                    <select
                                      aria-label={`Unit penugasan ${index + 1}`}
                                      value={item.orgNodeId}
                                      onChange={(e) => updateItem(item.key, nodePositions ? { orgNodeId: e.target.value, positionId: "" } : { orgNodeId: e.target.value })}
                                      className={selectClass}
                                    >
                                      <option value="">Pilih unit / departemen…</option>
                                      {nodeOptions
                                        .filter((n) => n.active || n.id === item.orgNodeId)
                                        .map((n) => (
                                          <option key={n.id} value={n.id} data-org-level={n.kind.toLowerCase()}>
                                            {n.label}{n.active ? "" : " (nonaktif)"}
                                          </option>
                                        ))}
                                    </select>

                                    <select
                                      aria-label={`Jabatan penugasan ${index + 1}`}
                                      value={item.positionId}
                                      onChange={(e) => updateItem(item.key, { positionId: e.target.value })}
                                      className={selectClass}
                                    >
                                      <option value="">{nodePositions && !item.orgNodeId ? "Pilih unit lebih dulu…" : "Pilih jabatan…"}</option>
                                      {positionsForNode(positions.filter((p) => p.active || p.id === item.positionId), nodePositions, item.orgNodeId)
                                        .map((p) => {
                                          const granted = nodePositions?.find((r) => r.nodeId === item.orgNodeId && r.positionId === p.id)?.role;

                                          return (<option key={p.id} value={p.id}>{p.name}{granted ? ` (hak akses: ${ROLE_LABELS[granted]})` : ""}</option>);
                                        })}
                                    </select>

                                    <button
                                      type="button"
                                      onClick={() => setDraft({ ...draft, items: draft.items.filter((i) => i.key !== item.key) })}
                                      aria-label={`Hapus penugasan ${index + 1}`} title={`Hapus penugasan ${index + 1}`}
                                      className="inline-flex size-9 items-center justify-center rounded-lg transition btn-danger"
                                    >
                                      <Trash2 className="size-4" />
                                    </button>
                                  </div>
                                ))}

                                {draft.items.length === 0 && (
                                  <p className="text-xs text-amber-700">Tanpa penugasan, pengguna tidak punya cakupan unit.</p>
                                )}

                                <button
                                  type="button"
                                  onClick={() => setDraft({ ...draft, items: [...draft.items, { key: draftKey.current++, orgNodeId: "", positionId: "" }] })}
                                  disabled={draft.items.length >= MAX_ASSIGNMENTS}
                                  className={`${secondaryButton} btn-create`}
                                >
                                  <Plus className="size-4" />
                                  Tambah penugasan
                                </button>
                              </fieldset>
                              )}

                              {!!user.history?.length && (
                                <div>
                                  <p className="mb-1 text-xs font-medium text-slate-600">Riwayat penugasan</p>
                                  <ul className="space-y-0.5 text-xs text-slate-600">
                                    {user.history.map((h) => (
                                      <li key={h.id}>
                                        {positionById.get(h.positionId)?.name ?? "—"} · {nodeById.get(h.orgNodeId)?.label ?? "—"} · sejak {h.startedAt} · {h.endedAt ? `berakhir ${h.endedAt}` : "masih berlaku"}
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}

                              {draftError && <p role="alert" className="text-sm text-red-600">{draftError}</p>}

                              <div className="flex gap-2">
                                <button type="submit" disabled={pending} className={`${primaryButton} btn-primary`}>
                                  {pending ? "Menyimpan…" : "Simpan"}
                                </button>
                                <button type="button" onClick={cancelEdit} disabled={pending} className={`${secondaryButton} btn-neutral`}>Batal</button>
                                {groupAdmin && !isSelf && user.status === "Aktif" && (
                                  <button type="button" onClick={() => resetTwoStep(user)} disabled={pending} title="Dipakai bila ponsel pengguna hilang" className={`${secondaryButton} ml-auto btn-danger`}>Atur ulang verifikasi 2 langkah</button>
                                )}
                              </div>
                            </form>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                
  };

  return (
    <div className="space-y-6" aria-busy={pending}>
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Pengguna</h1>
          <p className="text-sm text-muted-foreground">
            Kelola akun, peran, dan penugasan. Pengguna dibuat melalui undangan email.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
        <Link href="/users/roles" className="inline-flex h-9 items-center justify-center rounded-lg px-4 text-sm font-medium btn-neutral">
          Role dan Izin
        </Link>
        <Link href="/users/access-requests" className="inline-flex h-9 items-center justify-center rounded-lg px-4 text-sm font-medium btn-neutral">
          Permintaan Akses
        </Link>
        <Link
          href="/users/invite"
          className="inline-flex h-9 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium transition focus:outline-none focus-visible:ring-2 btn-create"
        >
          <MailPlus className="size-4" />
          Undang Pengguna
        </Link>
        </div>
      </div>

      {handover && <ResponsibilityHandover userName={handover.user.name} blockers={handover.blockers} pending={pending} onCancel={() => setHandover(null)} onConfirm={(replacements) => recover(handover.user, replacements)} />}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
        {summary.map((item) => (
          <Card key={item.label} className="gap-0 border-card-edge shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
            <CardHeader className="flex flex-row items-center justify-between gap-2 py-2.5">
              <p className="text-sm font-medium">{item.label}</p>
              <item.icon className="size-4 shrink-0" />
            </CardHeader>
            <CardContent className="px-5 pt-4 pb-1">
              <p className="text-3xl tracking-tight font-bold">{item.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="gap-0 overflow-hidden border-card-edge py-0 shadow-sm">
        <div className="space-y-3 border-b bg-card-toolbar p-5">
          <div className="flex flex-wrap gap-3">
            <SuggestSearch id="search-users" label="Cari pengguna" placeholder="Cari nama, email, NOID..." value={search} onSubmit={setSearch} suggest={suggest} className="relative sm:w-72" />

            <select aria-label="Saring peran" value={role} onChange={(e) => setRole(e.target.value)} className={selectClass}>
              <option value="all">Semua Peran</option>
              {ROLE_DISPLAY_ORDER.map((r) => (<option key={r} value={r} data-role={r}>{ROLE_LABELS[r]}</option>))}
            </select>

            <select aria-label="Saring unit" value={unit} onChange={(e) => setUnit(e.target.value)} className={selectClass}>
              <option value="all">Semua Unit</option>
              <option value="grup">Tingkat grup</option>
              {unitOptions.map((u) => (<option key={u.id} value={u.id} data-org-level="unit">{u.label}</option>))}
            </select>

            <select aria-label="Saring status" value={status} onChange={(e) => setStatus(e.target.value)} className={selectClass}>
              <option value="all">Semua Status</option>
              {STATUSES.map((s) => (<option key={s} value={s}>{s}</option>))}
            </select>
            {filtersActive && (
              <button type="button" onClick={() => { setSearch(""); setRole("all"); setUnit("all"); setStatus("all"); }} className="inline-flex h-9 items-center rounded-lg px-3 text-sm font-medium btn-neutral">
                Hapus saringan
              </button>
            )}
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <label className="flex h-9 items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={grouped} onChange={(e) => setGrouped(e.target.checked)} />
                Kelompokkan per peran
              </label>
              <details className="relative">
                <summary className="inline-flex h-9 cursor-pointer list-none items-center rounded-lg px-3 text-sm font-medium btn-neutral [&::-webkit-details-marker]:hidden">Kolom ▾</summary>
                <div className="absolute right-0 z-20 mt-1 w-56 space-y-2 rounded-lg border border-slate-200 bg-white p-3 shadow-lg">
                  {COLUMNS.map((c) => (
                    <label key={c.key} className="flex items-center gap-2 text-sm text-slate-700">
                      <input type="checkbox" checked={shows(c.key)} onChange={(e) => setHiddenColumns((cur) => (e.target.checked ? cur.filter((x) => x !== c.key) : [...cur, c.key]))} />
                      {c.label}
                    </label>
                  ))}
                </div>
              </details>
            </div>
          </div>
        </div>

        <CardContent className="bg-white p-0">
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Tabel yang dapat digulir">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  {([["name", "Pengguna", true], ["role", "Peran", shows("role")], [null, "Penugasan", shows("assignment")], ["last", "Status / terakhir masuk", shows("status")]] as [SortKey | null, string, boolean][]).filter(([, , on]) => on).map(([key, label]) => (
                    <th key={label} scope="col" aria-sort={key && sort?.key === key ? (sort.desc ? "descending" : "ascending") : undefined} className="px-3 py-3 text-left font-semibold">
                      {key ? (
                        <button type="button" onClick={() => setSort(nextSort(sort, key))} className="inline-flex items-center gap-1 rounded font-[inherit] uppercase tracking-[inherit] hover:underline">
                          {label}
                          <span aria-hidden="true">{sort?.key === key ? (sort.desc ? "↓" : "↑") : "↕"}</span>
                        </button>
                      ) : label}
                    </th>
                  ))}
                  <th scope="col" className="px-3 py-3 text-right font-semibold">Aksi</th>
                </tr>
              </thead>

              <tbody>
                {!grouped && view.rows.map(renderUser)}
                {grouped && sectionRoles.map((rk) => (
                  <React.Fragment key={rk}>
                    <tr data-role={rk} className="border-t border-slate-100">
                      <td colSpan={columnCount} className="p-0">
                        <RoleHeader role={rk} count={membersOf(rk).length} open={sections.isOpen(rk)} onToggle={() => sections.toggle(rk)} id={`users-role-${rk}`} controls={false} />
                      </td>
                    </tr>
                    {sections.isOpen(rk) && membersOf(rk).length === 0 && (
                      <tr>
                        <td colSpan={columnCount} className="px-3 py-4 text-sm text-muted-foreground">Tidak ada pengguna dengan peran ini.</td>
                      </tr>
                    )}
                    {sections.isOpen(rk) && membersOf(rk).map(renderUser)}
                  </React.Fragment>
                ))}

                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={columnCount} className="py-12 text-center text-muted-foreground">
                      {users.length === 0 ? "Belum ada pengguna." : "Tidak ada pengguna yang sesuai dengan saringan."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center gap-3 border-t bg-slate-50/70 px-5 py-3">
            <p className="text-xs text-muted-foreground" aria-live="polite">
              {grouped ? `Menampilkan ${filtered.length} dari ${users.length} pengguna` : `Menampilkan ${view.from}–${view.to} dari ${view.total} pengguna`}
              {!grouped && view.total !== users.length && ` (disaring dari ${users.length})`}
            </p>
            {!grouped && (
              <div className="ml-auto flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <label className="flex items-center gap-1.5">
                  Baris per halaman
                  <select aria-label="Baris per halaman" value={size} onChange={(e) => setSize(Number(e.target.value))} className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs">
                    {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
                <span>Halaman {view.page} dari {view.pages}</span>
                <button type="button" disabled={view.page <= 1} onClick={() => goTo(view.page - 1)} className="h-8 rounded-lg px-3 text-xs font-medium disabled:opacity-60 btn-neutral">Sebelumnya</button>
                <button type="button" disabled={view.page >= view.pages} onClick={() => goTo(view.page + 1)} className="h-8 rounded-lg px-3 text-xs font-medium disabled:opacity-60 btn-neutral">Berikutnya</button>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <Card className="border-card-edge shadow-sm">
        <CardHeader className="border-b">
          <CardTitle className="text-base">Hak Akses per Peran</CardTitle>
          <p className="text-xs">Referensi hanya-baca; dikelompokkan menurut peran.</p>
        </CardHeader>
        <CardContent className="p-5">
          <PermissionMatrix />
        </CardContent>
      </Card>
    </div>
  );
}
