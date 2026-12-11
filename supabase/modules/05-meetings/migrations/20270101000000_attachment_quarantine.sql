-- =====================================================================
-- Pengerasan lampiran dengan KARANTINA (usulan pemilik 2026-12-11).
--   * Peramban hanya boleh mengunggah ke bucket "attachments-quarantine", yang TIDAK dapat dibaca siapa pun.
--   * Server memeriksa ISI berkas (bukan hanya namanya) lalu, hanya bila lulus, memindahkannya ke bucket "attachments".
--   * Kebijakan unggah langsung ke "attachments" dicabut, sehingga pemeriksaan tidak dapat dilewati: attachment_register
--     hanya menerima objek yang ada di "attachments".
-- Wewenang unggah, membaca, batas ukuran, dan jenis berkas tidak berubah.
-- =====================================================================

begin;

do $storage$
begin
  if to_regclass('storage.buckets') is not null and to_regclass('storage.objects') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('attachments-quarantine', 'attachments-quarantine', false, 52428800, null)
    on conflict (id) do update set public = false;

    -- Karantina: hanya unggah, pada path rapat/tugas yang boleh ditambah pemanggil. Tidak ada kebijakan baca, ubah, atau hapus.
    execute $p$create policy "attachments_quarantine_upload" on storage.objects for insert to authenticated
      with check (bucket_id = 'attachments-quarantine' and exists (select 1 from public.attachment_path_target(name) t where public.attachment_can_add(t.kind, t.target)))$p$;

    execute 'drop policy if exists "attachments_upload" on storage.objects';
  end if;
end
$storage$;

commit;

-- =====================================================================
-- ROLLBACK (manual): buat kembali kebijakan "attachments_upload" dari 20261216000000_attachments.sql, lalu
--   drop policy "attachments_quarantine_upload" on storage.objects. Bucket karantina dapat dikosongkan dan dihapus.
-- =====================================================================
