/** Keterangan akun pada daftar pilihan: nama, jabatan, dan penempatannya ("Budi — Manager Departemen Program"). */
export const accountLabel = (name: string, placement: string | null | undefined) => `${name} — ${placement?.trim() || "belum ada penugasan"}`;
