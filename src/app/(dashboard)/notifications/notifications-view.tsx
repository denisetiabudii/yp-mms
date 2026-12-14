"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Bell,
  CalendarCheck,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Clock3,
  FileText,
  RotateCcw,
  ShieldAlert,
  XCircle,
} from "lucide-react";

import { prefixPath, useBasePath } from "@/components/app-path";
import { useToast } from "@/components/feedback/toast-provider";
import { Card, CardContent } from "@/components/ui/card";
import { CURRENT_USER, todayJakarta } from "@/lib/actions";
import { diffDays } from "@/lib/dates";
import { PEOPLE } from "@/lib/meetings";
import { listPage } from "@/lib/notification-done";
import { prototypeResolver, type TargetResolver } from "@/lib/notification-target";
import {
  KIND_CATEGORY,
  buildNotifications,
  dateOf,
  type Notification,
  type NotificationCategory,
  type NotificationKind,
} from "@/lib/notifications";

import { NotificationDetail } from "./notification-detail";
import { compactFilterClass as selectClass } from "@/components/ui/form-styles";

const icons: Record<NotificationKind, { icon: React.ComponentType<{ className?: string }>; color: string; bg: string }> = {
  undangan: { icon: CalendarCheck, color: "text-blue-600", bg: "bg-blue-50" },
  pengingat: { icon: Bell, color: "text-amber-600", bg: "bg-amber-50" },
  dibatalkan: { icon: XCircle, color: "text-red-600", bg: "bg-red-50" },
  "notulen-review": { icon: FileText, color: "text-amber-600", bg: "bg-amber-50" },
  "notulen-revisi": { icon: RotateCcw, color: "text-orange-600", bg: "bg-orange-50" },
  "notulen-disetujui": { icon: CheckCircle2, color: "text-emerald-600", bg: "bg-emerald-50" },
  "tugas-baru": { icon: ClipboardList, color: "text-indigo-600", bg: "bg-indigo-50" },
  deadline: { icon: Clock3, color: "text-amber-600", bg: "bg-amber-50" },
  terlambat: { icon: AlertTriangle, color: "text-red-600", bg: "bg-red-50" },
  verifikasi: { icon: CheckCircle2, color: "text-amber-600", bg: "bg-amber-50" },
  "tugas-selesai": { icon: CheckCircle2, color: "text-emerald-600", bg: "bg-emerald-50" },
  "tindak-lanjut-kosong": { icon: AlertTriangle, color: "text-amber-600", bg: "bg-amber-50" },
  permintaan: { icon: ClipboardList, color: "text-blue-600", bg: "bg-blue-50" },
  keamanan: { icon: ShieldAlert, color: "text-rose-600", bg: "bg-rose-50" },
};

/**
 * Pemilih "simulasi pengguna" membaca notifikasi orang lain: hanya untuk pengembangan lokal
 * (NODE_ENV dipasang saat build). Di produksi ia tidak dirender dan tidak berlaku.
 */
const SIMULATION_ENABLED = process.env.NODE_ENV !== "production";

const TABS = ["Semua", "Belum dibaca", "Rapat", "Notulen", "Tugas", "Keamanan"] as const;
type Tab = (typeof TABS)[number];

/**
 * Mode Demo: notifikasi milik pengguna demo (peristiwa tersimpan + item turunan) beserta status bacanya, yang
 * disimpan di data demo. Tanpa ini, layar memakai data prototipe lama (perilaku produksi tidak berubah).
 */
export type NotificationsDemoSource = {
  items: Notification[];
  readIds: string[];
  /** `all` = "Tandai semua dibaca" (pesan umpan balik khusus). Membuka rincian TIDAK memanggil ini. */
  onSetRead: (ids: string[], read: boolean, options?: { all?: boolean }) => void;
  /** Periksa tujuan terhadap data dan hak akses terkini (dipakai saat rincian dibuka dan sebelum berpindah halaman). */
  resolveTarget?: TargetResolver;
};

export function NotificationsView({ loginName, demo: demoSource, database }: { loginName: string; demo?: NotificationsDemoSource; database?: NotificationsDemoSource }) {
  // Sumber nyata (Mode Demo atau database): daftar dan status baca dari sumber itu, tanpa simulasi pengguna prototipe.
  const demo = demoSource ?? database;
  const today = todayJakarta();
  const router = useRouter();
  const basePath = useBasePath();
  const toast = useToast();
  const resolveTarget = demo?.resolveTarget ?? prototypeResolver;

  /*
    SIMULASI PENGGUNA: akun masuk Anda (mis. Administrator) tidak ada di data
    contoh, jadi pilih salah satu pengguna contoh untuk melihat notifikasinya.
    Di produksi, notifikasi diambil untuk pengguna yang sedang masuk saja.
  */
  const options = Array.from(new Set([loginName, ...PEOPLE.map((p) => p.name)]));
  const [simulatedUser, setUser] = React.useState(
    () => (demo ? loginName : buildNotifications(loginName, todayJakarta()).length > 0 ? loginName : CURRENT_USER),
  );
  // Gagal-tertutup: di build produksi selalu hanya notifikasi milik akun yang login.
  const user = SIMULATION_ENABLED && !demo ? simulatedUser : loginName;

  const computed = React.useMemo(() => (demo ? [] : buildNotifications(user, today)), [demo, user, today]);
  const list = demo ? demo.items : computed;

  // Status baca disimpan di memori per pengguna simulasi. Contoh awal: yang lebih dari 3 hari dianggap sudah dibaca.
  const [read, setRead] = React.useState<Record<string, string[]>>({});
  const initialRead = React.useMemo(
    () => list.filter((n) => diffDays(dateOf(n.at), today) > 3).map((n) => n.id),
    [list, today],
  );
  const readIds = demo ? demo.readIds : (read[user] ?? initialRead);
  const isRead = (id: string) => readIds.includes(id);

  const [tab, setTab] = React.useState<Tab>("Semua");
  // Kartu yang sedang dibuka (hanya id; datanya selalu diambil dari daftar terkini). Tiap kartu dibuka/ditutup sendiri-sendiri;
  // tab/saringan tidak berubah dan status baca maupun status insiden tidak berubah karena membuka/menutup.
  const [expanded, setExpanded] = React.useState<string[]>([]);
  const isOpen = (id: string) => expanded.includes(id);
  const toggleOpen = (id: string) => setExpanded((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const collapse = (id: string) => setExpanded((cur) => cur.filter((x) => x !== id));

  function setReadIds(ids: string[], options?: { all?: boolean }) {
    if (demo) {
      const before = new Set(demo.readIds);
      const after = new Set(ids);

      demo.onSetRead(ids.filter((id) => !before.has(id)), true, options);
      demo.onSetRead(demo.readIds.filter((id) => !after.has(id)), false, options);
      return;
    }

    setRead((current) => ({ ...current, [user]: ids }));
  }

  const toggle = (id: string) => setReadIds(isRead(id) ? readIds.filter((x) => x !== id) : [...readIds, id]);
  const markAll = () => setReadIds(list.map((n) => n.id), { all: true });

  // Berpindah halaman HANYA setelah pengguna menekan tombol tindakan (atau "Lihat ..."), dan akses diperiksa ulang saat itu.
  function perform(n: Notification) {
    const target = resolveTarget(n.href);

    if (!target.ok) {
      const list = n.note ? listPage(n.href) : null;

      if (list) {
        go(list.href);
        toast.info(n.note!);

        return;
      }

      toast.error(target.reason === "missing" ? "Data terkait sudah tidak tersedia, sehingga tindakan tidak dapat dilakukan." : target.message);

      return;
    }

    go(target.href);
    if (n.note) toast.info(n.note);
  }

  function go(href: string) {
    router.push(prefixPath(basePath, href));
  }

  function openLink(n: Notification, href: string) {
    if (!isRead(n.id)) toggle(n.id);
    go(href);
    if (n.note) toast.info(n.note);
  }

  const unread = list.filter((n) => !isRead(n.id));
  const filtered = list.filter(
    (n) => tab === "Semua" || (tab === "Belum dibaca" ? !isRead(n.id) : KIND_CATEGORY[n.kind] === (tab as NotificationCategory)),
  );

  const groups: { label: string; items: Notification[] }[] = [
    { label: "Hari ini", items: filtered.filter((n) => dateOf(n.at) >= today) },
    { label: "Kemarin", items: filtered.filter((n) => diffDays(dateOf(n.at), today) === 1) },
    { label: "Sebelumnya", items: filtered.filter((n) => diffDays(dateOf(n.at), today) > 1) },
  ].filter((group) => group.items.length > 0);

  const tabCount = (t: Tab) =>
    t === "Semua" ? list.length : t === "Belum dibaca" ? unread.length : list.filter((n) => KIND_CATEGORY[n.kind] === t).length;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Notifikasi</h1>
          <p className="text-sm text-muted-foreground">
            {unread.length > 0 ? `${unread.length} belum dibaca` : "Semua notifikasi sudah dibaca"}
          </p>
        </div>

        <button
          type="button"
          onClick={markAll}
          disabled={unread.length === 0}
          className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border px-4 text-sm font-medium transition focus:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50 btn-neutral"
        >
          <CheckCheck className="size-4" />
          Tandai semua dibaca
        </button>
      </div>

      {SIMULATION_ENABLED && !demo && (
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-amber-300 bg-amber-50 px-4 py-2.5 text-sm">
        <label htmlFor="sim-user" className="font-medium text-amber-800">Simulasi pengguna:</label>
        <select id="sim-user" value={user} onChange={(e) => setUser(e.target.value)} className={selectClass}>
          {options.map((name) => (
            <option key={name} value={name}>{name === loginName ? `${name} (akun masuk)` : name}</option>
          ))}
        </select>
        <span className="text-xs text-amber-700">Hanya untuk pengembangan; di produksi hanya notifikasi milik pengguna yang masuk.</span>
      </div>
      )}

      <div role="tablist" aria-label="Saring notifikasi" className="flex flex-wrap gap-1.5">
        {TABS.filter((t) => t !== "Keamanan" || list.some((n) => n.kind === "keamanan")).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              tab === t ? "bg-blue-600 text-white" : "border border-slate-200 bg-white text-slate-600 hover:bg-blue-50"
            }`}
          >
            {t} ({tabCount(t)})
          </button>
        ))}
      </div>

      {groups.length === 0 ? (
        <Card className="border-card-edge shadow-sm">
          <CardContent className="py-14 text-center">
            <Bell className="mx-auto size-10 text-slate-300" />
            <p className="mt-3 text-sm text-muted-foreground">
              {list.length === 0 ? "Belum ada notifikasi untuk pengguna ini." : "Tidak ada notifikasi pada saringan ini."}
            </p>
          </CardContent>
        </Card>
      ) : (
        groups.map((group) => (
          <section key={group.label} aria-label={group.label} className="space-y-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">{group.label}</h2>

            <ul className="space-y-3">
              {group.items.map((n) => {
                const style = icons[n.kind];
                const unreadItem = !isRead(n.id);
                const open = isOpen(n.id);
                const titleId = `ntf-title-${n.id}`;
                const panelId = `ntf-panel-${n.id}`;

                return (
                  <li
                    key={n.id}
                    data-notification-card=""
                    data-expanded={open ? "true" : "false"}
                    onKeyDown={(event) => {
                      if (event.key === "Escape" && open) {
                        collapse(n.id);
                        (event.currentTarget.querySelector("[data-notification-toggle]") as HTMLElement | null)?.focus();
                      }
                    }}
                    className={`min-w-0 overflow-hidden rounded-xl border shadow-sm transition ${unreadItem ? "border-blue-200 bg-blue-50/50" : "border-card-edge bg-white"}`}
                  >
                    <div className="flex items-center gap-3 px-4 py-3">
                      <div className={`shrink-0 rounded-lg p-2 ${style.bg}`}>
                        <style.icon className={`size-4 ${style.color}`} />
                      </div>

                      <button
                        type="button"
                        data-notification-toggle=""
                        onClick={() => toggleOpen(n.id)}
                        aria-expanded={open}
                        aria-controls={panelId}
                        className="flex min-h-9 min-w-0 flex-1 items-center gap-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
                      >
                        <span id={titleId} className={`min-w-0 flex-1 break-words text-sm ${unreadItem ? "font-semibold text-slate-900" : "font-medium text-slate-700"}`}>{n.title}</span>
                        <ChevronDown aria-hidden="true" className={`size-4 shrink-0 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} />
                      </button>

                      <button
                        type="button"
                        onClick={() => toggle(n.id)}
                        aria-label={unreadItem ? "Tandai sudah dibaca" : "Tandai belum dibaca"}
                        title={unreadItem ? "Tandai sudah dibaca" : "Tandai belum dibaca"}
                        className="inline-flex size-6 shrink-0 items-center justify-center rounded-full hover:bg-blue-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
                      >
                        <span className={`size-2.5 rounded-full ${unreadItem ? "bg-blue-600" : "border border-slate-300"}`} />
                      </button>
                    </div>

                    {!!n.links?.length && (
                      <div className="flex flex-wrap gap-2 px-4 pb-3 pl-15">
                        {n.links.map((link) => (
                          <button key={`${link.href}-${link.label}`} type="button" onClick={() => openLink(n, link.href)} className="inline-flex min-h-8 items-center rounded-lg px-3 py-1 text-left text-xs font-medium btn-primary">
                            {link.label}
                          </button>
                        ))}
                      </div>
                    )}

                    {open && (
                      <NotificationDetail
                        id={panelId}
                        labelledBy={titleId}
                        notification={n}
                        read={!unreadItem}
                        target={resolveTarget(n.href)}
                        showTarget={!n.links?.length}
                        action={n.action}
                        onCollapse={() => collapse(n.id)}
                        onToggleRead={() => toggle(n.id)}
                        onAct={() => perform(n)}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}

      <p className="text-xs text-muted-foreground">
        {database
          ? "Notifikasi dalam aplikasi untuk rapat, notulen, dan tindak lanjut, termasuk pengingat rapat dan batas waktu. Menampilkan hingga 200 terbaru. Notifikasi email belum tersedia."
          : "Notifikasi dalam aplikasi mencakup undangan, pengingat, notulen, dan tugas. Pengiriman email belum aktif. Pada tampilan contoh ini status baca tidak tersimpan permanen."}
      </p>
    </div>
  );
}
