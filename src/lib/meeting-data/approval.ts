/**
 * Perubahan penanggung jawab biasa dan moderator menunggu persetujuan penanggung jawab utama (migrasi 20270301000000). Teksnya sengaja memuat
 * "Permintaan sudah diajukan;" supaya semua tampilan mengenalinya (lib/approval-pending) sebagai "Menunggu persetujuan", bukan kegagalan.
 */
export const CHANGE_ASKED = "Perubahan ini perlu persetujuan penanggung jawab utama. Permintaan sudah diajukan; perubahan dijalankan begitu disetujui.";

/** Kode galat database untuk "perlu persetujuan". */
export const APPROVAL_CODE = "YP003";
