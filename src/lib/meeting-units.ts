/**
 * SATU tempat untuk nama dan pilihan saringan unit/departemen sebuah rapat.
 *
 *  - Rapat DATABASE membawa nama (dan kode) unitnya sendiri, dibaca dari `org_nodes` saat data dibaca
 *    (`mapMeetingRow`). Id database tidak ada di daftar unit prototipe, jadi daftar itu tidak dipakai untuknya.
 *  - Rapat prototipe/demo tidak membawa nama: dicari di daftar unit prototipe, seperti sebelumnya.
 *  - Pilihan saringan untuk data database diturunkan dari rapat yang sudah disaring hak aksesnya, sehingga tidak
 *    menampilkan apa pun di luar yang boleh dilihat pengguna.
 */
import { DEPARTMENTS, UNITS, getDepartment, getUnit } from "@/lib/meetings";
import type { Meeting } from "@/lib/meeting-data/model";

export type UnitOption = { id: string; name: string; code: string };

export const unitNameOf = (m: Meeting): string | undefined => m.unitName ?? getUnit(m.unitId)?.name;

export const departmentNameOf = (m: Meeting): string | undefined => m.departmentName ?? getDepartment(m.departmentId)?.name;

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "id");
const fromDatabase = (meetings: readonly Meeting[]) => meetings.filter((m) => m.source === "database");

export function unitOptions(meetings: readonly Meeting[]): UnitOption[] {
  const rows = fromDatabase(meetings);

  if (rows.length === 0) return UNITS.map((u) => ({ id: u.id, name: u.name, code: u.code }));

  const found = new Map<string, UnitOption>();

  for (const m of rows) {
    const name = unitNameOf(m);

    if (name) found.set(m.unitId, { id: m.unitId, name, code: m.unitCode ?? name });
  }

  return [...found.values()].sort(byName);
}

/** Departemen/divisi untuk unit terpilih; `unitId` "all" = semua. */
export function departmentOptions(meetings: readonly Meeting[], unitId: string): { id: string; name: string }[] {
  const rows = fromDatabase(meetings);

  if (rows.length === 0) return DEPARTMENTS.filter((d) => unitId === "all" || d.unitId === unitId).map((d) => ({ id: d.id, name: d.name }));

  const found = new Map<string, { id: string; name: string }>();

  for (const m of rows) {
    const name = departmentNameOf(m);

    if (m.departmentId && name && (unitId === "all" || m.unitId === unitId)) found.set(m.departmentId, { id: m.departmentId, name });
  }

  return [...found.values()].sort(byName);
}

/** Apakah rapat ini masuk saringan unit dan departemen/divisi terpilih ("all" = tanpa saringan). */
export const matchesOrg = (m: Meeting, unit: string, department: string): boolean =>
  (unit === "all" || m.unitId === unit) && (department === "all" || m.departmentId === department);
