-- Fungsi bantu internal tidak boleh dipanggil langsung oleh pengguna (2026-12-18, hasil pemeriksaan celah).
--   * meeting_node_users, parent_node_users, meeting_ancestor_nodes: sebelumnya siapa pun yang sudah masuk dapat meminta DAFTAR ID ANGGOTA
--     unit mana pun, termasuk unit lain, karena fungsinya melewati aturan akses tabel.
--   * meeting_parent_quorum: sebelumnya dapat dipanggil untuk rapat mana pun yang belum dimulai, sehingga membocorkan jumlah peserta
--     rapat yang tidak boleh dilihat penanyanya.
--   * audit_logs_scope: fungsi pemicu yang seharusnya tidak punya izin panggil untuk siapa pun.
-- Aplikasi tidak memanggilnya dari layar. Pemicu dan fungsi berwenang penuh yang memakainya tetap berjalan (hak diperiksa atas pemilik fungsi).
-- Prasyarat: 20270225000000.

revoke all on function public.meeting_node_users(uuid) from public, anon, authenticated;
revoke all on function public.parent_node_users(uuid) from public, anon, authenticated;
revoke all on function public.meeting_ancestor_nodes(uuid) from public, anon, authenticated;
revoke all on function public.meeting_parent_quorum(uuid) from public, anon, authenticated;
revoke all on function public.audit_logs_scope() from public, anon, authenticated;

-- ROLLBACK (manual): grant execute on function public.meeting_node_users(uuid), public.parent_node_users(uuid), public.meeting_ancestor_nodes(uuid),
--   public.meeting_parent_quorum(uuid) to authenticated.
