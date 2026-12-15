"use client";

import * as React from "react";

import type { ActionItem } from "@/lib/actions";
import type { Meeting } from "@/lib/meeting-data/model";
import type { OrgNodeLite } from "@/domain/org-selection";
import { DEPARTMENTS, getMeeting, PEOPLE, UNITS } from "@/lib/meetings";
import { MINUTES, type Minute } from "@/lib/minutes";

/**
 * Sumber data untuk layar klien. Mode Demo mengisinya dari store demo (data sudah disaring sesuai hak akses
 * pengguna). Di produksi konteks ini tidak pernah diisi, sehingga hook jatuh ke data lama (perilaku produksi
 * tidak berubah). Setelah semua halaman produksi dipindahkan, jalur "data lama" ini dihapus.
 */
export type Person = {
  id: string;
  name: string;
  position: string;
  unitId: string;
  /** Node organisasi tempat pengguna ditugaskan (unit/departemen/divisi). Dasar penyaringan pilihan pada formulir rapat. */
  orgNodeIds: readonly string[];
  /** CEO sudah otomatis melihat semua rapat, jadi tidak masuk pilihan wajib diundang. */
  isCeo?: boolean;
};

export type DataSourceValue = {
  meetings: Meeting[];
  minutes: Minute[];
  actions: ActionItem[];
  people: readonly Person[];
  /** Struktur organisasi aktif (grup, unit, departemen, divisi). */
  orgNodes: readonly OrgNodeLite[];
  /** Mode Demo: kewenangan fitur pengguna saat ini (turunan policy). Produksi tidak mengisinya (perilaku lama). */
  permissions?: { createMeeting: boolean; createAction: boolean };
};

/** Data lama (produksi sementara): pengguna ditugaskan pada unitnya; pohon dari UNITS dan DEPARTMENTS. */
const LEGACY_PEOPLE: readonly Person[] = PEOPLE.map((p) => ({ ...p, orgNodeIds: [p.unitId] }));
const LEGACY_ORG: readonly OrgNodeLite[] = [
  { id: "grup", name: "Yuk Peduli Grup", kind: "grup", parentId: null },
  ...UNITS.map((u) => ({ id: u.id, name: u.name, kind: "unit", parentId: "grup" })),
  ...DEPARTMENTS.map((d) => ({ id: d.id, name: d.name, kind: "departemen", parentId: d.unitId })),
];

const DataSourceContext = React.createContext<DataSourceValue | null>(null);

export function DataSourceProvider({ value, children }: { value: DataSourceValue; children: React.ReactNode }) {
  return <DataSourceContext.Provider value={value}>{children}</DataSourceContext.Provider>;
}

export function useDataSource(): DataSourceValue | null {
  return React.useContext(DataSourceContext);
}

/** Notulen yang boleh dilihat pengguna (demo) atau data lama (produksi sementara). */
export function useMinutesList(): Minute[] {
  return React.useContext(DataSourceContext)?.minutes ?? MINUTES;
}

export function useMinuteLookup(): (meetingId: string) => Minute | undefined {
  const minutes = useMinutesList();

  return React.useCallback((meetingId: string) => minutes.find((m) => m.meetingId === meetingId), [minutes]);
}

/** Pengguna yang dapat dipilih pada formulir (demo: pengguna aktif; produksi sementara: data lama). */
export function usePeople(): readonly Person[] {
  return React.useContext(DataSourceContext)?.people ?? LEGACY_PEOPLE;
}

/** Struktur organisasi untuk pemilihan unit, departemen, dan akordeon peserta. */
export function useOrgNodes(): readonly OrgNodeLite[] {
  return React.useContext(DataSourceContext)?.orgNodes ?? LEGACY_ORG;
}

/** Cari rapat berdasarkan id. Demo: hanya rapat yang boleh dilihat pengguna; tidak ketemu = undefined. */
export function useMeetingLookup(): (id?: string) => Meeting | undefined {
  const source = React.useContext(DataSourceContext);

  return React.useCallback(
    (id?: string) => {
      if (!id) return undefined;

      return source ? source.meetings.find((m) => m.id === id) : getMeeting(id);
    },
    [source],
  );
}

/** Produksi: kewenangan dari server (lihat lib/auth/workflow-access). Tindak lanjut belum punya aturan database. */
const ProductionPermissionsContext = React.createContext<{ createMeeting: boolean; createAction: boolean } | null>(null);

export function ProductionPermissionsProvider({ createMeeting, children }: { createMeeting: boolean; children: React.ReactNode }) {
  const value = React.useMemo(() => ({ createMeeting, createAction: true }), [createMeeting]);

  return <ProductionPermissionsContext.Provider value={value}>{children}</ProductionPermissionsContext.Provider>;
}

/**
 * Kewenangan fitur untuk menyembunyikan tombol/tautan yang pasti ditolak: dari Mode Demo, atau dari server produksi.
 */
export function useDemoPermissions(): { createMeeting: boolean; createAction: boolean } | null {
  const demo = React.useContext(DataSourceContext)?.permissions;
  const production = React.useContext(ProductionPermissionsContext);

  return demo ?? production;
}
