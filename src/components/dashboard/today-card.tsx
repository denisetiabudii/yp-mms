"use client";

import Link from "@/components/plain-link";
import { CalendarCheck, CheckCircle2, ClipboardCheck, ClipboardList, FileText } from "lucide-react";

import { useMeetingLookup, useMinutesList } from "@/components/auth/data-source";
import { usePrototypeViewer, useVisibleActions } from "@/components/auth/viewer-provider";
import { todayJakarta } from "@/lib/actions";
import type { Meeting } from "@/lib/meeting-data/model";

type Item = { key: string; href: string; icon: typeof FileText; title: string; detail: string; urgent?: boolean };

const SHOWN = 6;

/** Ringkasan "Hari Ini" milik pengguna sendiri, dihitung dari data yang sudah dimuat Dasbor (hak akses sudah berlaku). */
export function TodayCard({ meetings, viewerId }: { meetings: Meeting[]; viewerId: string }) {
  const actions = useVisibleActions();
  const minutes = useMinutesList();
  const getMeeting = useMeetingLookup();
  const me = usePrototypeViewer()?.name ?? "";
  const today = todayJakarta();

  const items: Item[] = [
    ...meetings
      .filter((m) => m.date === today && (m.status === "Dijadwalkan" || m.status === "Berlangsung") && (m.leaderId === viewerId || m.notetakerId === viewerId || m.participantIds?.includes(viewerId)))
      .sort((a, b) => a.startTime.localeCompare(b.startTime))
      .map((m) => ({ key: `r-${m.id}`, href: `/meetings/${m.id}`, icon: CalendarCheck, title: m.title, detail: `Rapat pukul ${m.startTime} WIB` })),
    ...minutes
      .filter((n) => n.status === "Menunggu Tinjauan" && getMeeting(n.meetingId)?.leaderId === viewerId)
      .map((n) => ({ key: `n-${n.meetingId}`, href: `/minutes/${n.meetingId}`, icon: FileText, title: getMeeting(n.meetingId)?.title ?? "Notulen", detail: "Notulen menunggu tinjauan Anda", urgent: true })),
    ...actions
      .filter((a) => me && a.pic === me && a.status !== "Selesai" && a.status !== "Dibatalkan" && a.status !== "Menunggu verifikasi" && a.deadline <= today)
      .map((a) => ({ key: `t-${a.id}`, href: `/action-items/${a.id}`, icon: ClipboardList, title: a.title, detail: a.deadline < today ? `Tugas terlambat (tenggat ${a.deadline})` : "Tugas jatuh tempo hari ini", urgent: a.deadline < today })),
    ...actions
      .filter((a) => me && a.verifier === me && a.status === "Menunggu verifikasi")
      .map((a) => ({ key: `v-${a.id}`, href: `/action-items/${a.id}`, icon: ClipboardCheck, title: a.title, detail: "Menunggu verifikasi Anda" })),
  ];

  return (
    <section aria-labelledby="today-title" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <h2 id="today-title" className="text-base font-semibold text-slate-800">
        Hari Ini{items.length > 0 ? ` · ${items.length} hal` : ""}
      </h2>
      {items.length === 0 ? (
        <p className="mt-2 flex items-center gap-2 text-sm text-slate-600">
          <CheckCircle2 className="size-5 shrink-0 text-emerald-600" aria-hidden="true" />
          Tidak ada rapat atau tugas yang menunggu Anda hari ini.
        </p>
      ) : (
        <>
          <ul className="mt-3 grid gap-2 lg:grid-cols-2">
            {items.slice(0, SHOWN).map((item) => (
              <li key={item.key}>
                <Link href={item.href} className={`flex min-h-14 items-center gap-3 rounded-xl border px-3 py-2 transition hover:shadow-md focus-visible:outline-2 focus-visible:outline-blue-600 ${item.urgent ? "border-amber-300 bg-amber-50" : "border-slate-200 bg-white"}`}>
                  <item.icon className={`size-5 shrink-0 ${item.urgent ? "text-amber-700" : "text-blue-600"}`} aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-slate-900">{item.title}</span>
                    <span className="block truncate text-xs text-slate-600">{item.detail}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {items.length > SHOWN && <p className="mt-2 text-xs text-slate-500">+{items.length - SHOWN} hal lain; lihat menu Tindak Lanjut dan Notulen.</p>}
        </>
      )}
    </section>
  );
}
