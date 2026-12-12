-- =====================================================================
-- Memulihkan master jabatan "Kepala Divisi" (permintaan pemilik 2026-12-12). Baris itu tidak ada lagi di database ini (terhapus lewat Master Jabatan sewaktu belum
-- dipakai), sehingga tidak ditawarkan di node mana pun. Di sini jabatan itu dibuat ulang bila belum ada, lalu ditawarkan di setiap node menurut bawaan
-- (grup, unit, departemen, dan divisi; hak akses Kepala Divisi). Bila sudah ada, tidak ada yang berubah; jabatan lain dan penugasan tidak disentuh.
-- "Koordinator" (hak akses yang sama) tetap ada dan tetap ditawarkan.
-- =====================================================================

begin;

insert into public.positions (name)
select 'Kepala Divisi'
 where not exists (select 1 from public.positions p where lower(btrim(p.name)) = 'kepala divisi');

select public.seed_node_positions(n.id) from public.org_nodes n;

commit;

-- =====================================================================
-- ROLLBACK (manual): delete from public.node_positions where position_id in (select id from public.positions where lower(btrim(name)) = 'kepala divisi')
--   and not exists (select 1 from public.user_assignments ua where ua.position_id = node_positions.position_id and ua.org_node_id = node_positions.org_node_id);
--   lalu hapus baris master 'Kepala Divisi' bila tidak dipakai.
-- =====================================================================
