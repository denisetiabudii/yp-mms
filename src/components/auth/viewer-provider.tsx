"use client";

import * as React from "react";

import { ACTION_ITEMS, type ActionItem } from "@/lib/actions";
import { MEETINGS, type Meeting } from "@/lib/meetings";
import { prototypeCanViewAction, prototypeCanViewMeeting, type Viewer } from "@/lib/prototype-access";

/**
 * PROTOTIPE: menyalurkan identitas sesi (dari server) ke layar dummy yang berupa komponen klien,
 * agar penyaringan data dummy memakai pengguna yang sebenarnya, bukan konstanta.
 * Ini bukan otorisasi: lihat catatan di src/lib/prototype-access.ts.
 */
const ViewerContext = React.createContext<Viewer | null>(null);

export function ViewerProvider({ viewer, children }: { viewer: Viewer; children: React.ReactNode }) {
  return <ViewerContext.Provider value={viewer}>{children}</ViewerContext.Provider>;
}

export function usePrototypeViewer() {
  return React.useContext(ViewerContext);
}

/**
 * Rapat dummy yang boleh tampil bagi pengguna saat ini. Tanpa pengguna: kosong (gagal-tertutup).
 *
 * @deprecated Tidak ada lagi pemakai: semua daftar rapat kini dimuat di server lewat
 * getMeetingQueries() (src/lib/meeting-data/server.ts). Dipertahankan sementara menunggu langkah
 * pembersihan tersendiri; tests/unit/meeting-data-boundary.test.ts menjaga agar tidak dipakai lagi.
 */
export function useVisibleMeetings(): Meeting[] {
  const viewer = usePrototypeViewer();

  return React.useMemo(
    () => (viewer ? MEETINGS.filter((m) => prototypeCanViewMeeting(m, viewer)) : []),
    [viewer],
  );
}

/**
 * Mode Demo: tugas yang sudah disaring oleh data demo (domain/policy). Bila ada, hook di bawah memakainya
 * dan TIDAK menyentuh data dummy lama. Di produksi konteks ini tidak pernah diisi.
 */
const ActionsOverrideContext = React.createContext<ActionItem[] | null>(null);

export function ActionsOverrideProvider({ actions, children }: { actions: ActionItem[]; children: React.ReactNode }) {
  return <ActionsOverrideContext.Provider value={actions}>{children}</ActionsOverrideContext.Provider>;
}

/** Tugas dummy yang boleh tampil bagi pengguna saat ini. Tanpa pengguna: kosong (gagal-tertutup). */
export function useVisibleActions(): ActionItem[] {
  const viewer = usePrototypeViewer();
  const override = React.useContext(ActionsOverrideContext);

  const legacy = React.useMemo(
    () => (viewer ? ACTION_ITEMS.filter((a) => prototypeCanViewAction(a, viewer)) : []),
    [viewer],
  );

  return override ?? legacy;
}
