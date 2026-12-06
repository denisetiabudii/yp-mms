import type { Meeting } from "@/lib/meeting-data/model";

/**
 * Hasil pembacaan satu rapat untuk pengguna yang sedang masuk.
 *
 * KONTRAK `canManage` (diputuskan untuk tahap data dummy; aturan produksi menunggu keputusan bisnis):
 *  1. Hanya petunjuk TAMPILAN (menampilkan tombol Ubah/Batalkan atau pesan "tidak berwenang").
 *     Setiap perubahan data tetap harus diotorisasi ulang di server dan database saat dijalankan.
 *  2. Dihitung oleh sumber data, bukan oleh halaman. Halaman tidak boleh membuat aturannya sendiri.
 *  3. Tidak pernah true untuk rapat yang tidak boleh dilihat pengguna (rapat itu tidak dikembalikan sama sekali).
 *  4. Tidak memuat aturan status. Kunci karena status (Berlangsung, Selesai, Dibatalkan) tetap
 *     ditentukan oleh `meetingLock(meeting)` agar kedua alasan bisa ditampilkan terpisah.
 *  5. Pada data dummy, aturannya adalah `prototypeCanManageMeeting` (pimpinan, notulis, atau Direktur
 *     Unit; dicocokkan lewat nama tampilan). Pada data langsung, identitas hanya dari sesi dan id
 *     pengguna di database, tidak pernah dari nama atau argumen dari klien. Siapa yang berhak
 *     mengelola rapat pada data langsung adalah keputusan bisnis yang belum diambil.
 */
export type MeetingDetail = {
  meeting: Meeting;
  canManage: boolean;
  /** Penanggung jawab: boleh mengatur izin akses dan penanggung jawab. Hanya diisi sumber database. */
  canManageAccess?: boolean;
};

/**
 * Pintu masuk tunggal pembacaan data rapat untuk SATU pengguna.
 *
 * Instans selalu terikat pada pengguna yang sedang masuk (dibuat per permintaan). Karena itu tidak
 * ada parameter pengguna, peran, atau unit pada metodenya: identitas tidak boleh datang dari
 * pemanggil. Implementasi dummy menyaring data statis; implementasi database (belum ada, belum
 * disetujui) harus membiarkan RLS Postgres yang menentukan baris yang boleh dilihat.
 *
 * Kegagalan infrastruktur dilaporkan dengan melempar galat (ditangani error.tsx), bukan dengan
 * nilai khusus, supaya halaman tidak membawa cabang galat yang tidak pernah dijalankan.
 */
export interface MeetingQueries {
  /** Rapat yang boleh dilihat pengguna. */
  listVisible(): Promise<Meeting[]>;

  /**
   * Satu rapat beserta hak kelolanya. `null` berarti "tidak ada ATAU tidak boleh dilihat": kedua
   * kasus sengaja tidak dapat dibedakan (mencegah penebakan id).
   */
  getById(id: string): Promise<MeetingDetail | null>;

  /** Rapat yang boleh dilihat pengguna dari daftar id (urutan mengikuti id). Hanya sumber database. */
  listByIds?(ids: string[]): Promise<Meeting[]>;
}
