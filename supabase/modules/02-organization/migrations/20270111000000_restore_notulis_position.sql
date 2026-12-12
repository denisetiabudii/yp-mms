-- =====================================================================
-- Memulihkan master jabatan "Notulis" (laporan pemilik 2026-12-12: "notulisnya hilang").
-- Penyebab sebenarnya: baris master jabatan "Notulis" tidak ada lagi di database ini (terhapus lewat Master Jabatan sewaktu belum dipakai), sehingga
-- migrasi 20270110000000 tidak punya baris untuk ditawarkan di tiap node. Di sini jabatan itu dibuat ulang bila belum ada, lalu ditawarkan di setiap node
-- (hak akses Staff). Bila sudah ada, tidak ada yang berubah. Jabatan "Kepala Divisi" juga tidak ada di database ini; tidak dipulihkan di sini karena belum
-- diminta (tambahkan lewat Master Jabatan bila perlu).
-- =====================================================================

begin;

insert into public.positions (name)
select 'Notulis'
 where not exists (select 1 from public.positions p where lower(btrim(p.name)) = 'notulis');

select public.seed_node_positions(n.id) from public.org_nodes n;

commit;

-- =====================================================================
-- ROLLBACK (manual): delete from public.node_positions where position_id in (select id from public.positions where lower(btrim(name)) = 'notulis')
--   and not exists (select 1 from public.user_assignments ua where ua.position_id = node_positions.position_id and ua.org_node_id = node_positions.org_node_id);
--   lalu hapus baris master 'Notulis' bila tidak dipakai.
-- =====================================================================
