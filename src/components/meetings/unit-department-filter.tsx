"use client";

import * as React from "react";

import { listFilterClass } from "@/components/ui/form-styles";
import type { Meeting } from "@/lib/meeting-data/model";
import { departmentOptions, unitOptions } from "@/lib/meeting-units";

/**
 * Saringan bertingkat Unit -> Departemen/Divisi untuk halaman yang memuat data banyak unit sekaligus, supaya data unit lain tidak bercampur.
 * Pilihan diturunkan dari rapat yang sudah disaring hak aksesnya (tidak menampilkan apa pun di luar yang boleh dilihat). Departemen baru aktif
 * setelah unit dipilih; mengganti unit mengosongkan pilihan departemen.
 */
export function UnitDepartmentFilter({ meetings, unit, department, onUnit, onDepartment }: {
  meetings: readonly Meeting[];
  unit: string;
  department: string;
  onUnit: (id: string) => void;
  onDepartment: (id: string) => void;
}) {
  const units = React.useMemo(() => unitOptions(meetings as Meeting[]), [meetings]);
  const departments = React.useMemo(() => (unit === "all" ? [] : departmentOptions(meetings as Meeting[], unit)), [meetings, unit]);

  return (
    <>
      <select aria-label="Saring unit" value={unit} onChange={(event) => { onUnit(event.target.value); onDepartment("all"); }} className={listFilterClass}>
        <option value="all">Semua Unit</option>
        {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
      </select>
      <select aria-label="Saring departemen atau divisi" value={department} onChange={(event) => onDepartment(event.target.value)} disabled={unit === "all" || departments.length === 0} className={`${listFilterClass} disabled:cursor-not-allowed disabled:border-dashed disabled:text-slate-500`}>
        <option value="all">{unit === "all" ? "Pilih unit dahulu" : departments.length === 0 ? "Tanpa departemen" : "Semua departemen/divisi"}</option>
        {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
      </select>
    </>
  );
}
