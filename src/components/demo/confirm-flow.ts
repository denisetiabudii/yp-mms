/**
 * Alur konfirmasi untuk aksi merusak/sulit dibatalkan (logika murni agar dapat diuji).
 * Aksi TIDAK dijalankan saat diminta; hanya saat dikonfirmasi. Batal tidak mengubah data apa pun.
 */
export type ConfirmSpec = {
  title: string;
  /** Rekaman yang akan terdampak (nama/judul). */
  itemLabel: string;
  warning: string;
  confirmLabel: string;
  /** Dijalankan hanya setelah konfirmasi. */
  execute: () => void;
};

export type ConfirmFlow = {
  pending: () => ConfirmSpec | null;
  request: (spec: ConfirmSpec) => void;
  confirm: () => boolean;
  cancel: () => void;
};

export function createConfirmFlow(onChange: () => void = () => undefined): ConfirmFlow {
  let current: ConfirmSpec | null = null;

  return {
    pending: () => current,
    request(spec) {
      current = spec;
      onChange();
    },
    confirm() {
      const spec = current;

      if (!spec) return false; // tidak ada permintaan: tidak ada yang dijalankan (juga mencegah konfirmasi ganda)

      current = null;
      onChange();
      spec.execute();

      return true;
    },
    cancel() {
      current = null;
      onChange();
    },
  };
}
