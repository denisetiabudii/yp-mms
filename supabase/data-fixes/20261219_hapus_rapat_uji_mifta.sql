-- Data-fix (bukan migrasi): menghapus rapat uji lama "Mifta cantik" (Rahasia, unit CRM, Dijadwalkan). Rapat ini bernotulis CEO dan tidak memenuhi
-- kuorum tingkat atas (hanya 2 peserta), sehingga notulisnya tidak dapat diganti tanpa menambah banyak peserta ke rapat Rahasia. Keputusan pemilik:
-- hapus rapat ujinya. Tidak ada tindak lanjut, notulen, lampiran, atau pengajuan terkait; peserta, penanggung jawab, dan notifikasi ikut terhapus
-- otomatis (ON DELETE CASCADE). Semua pemeriksaan di bawah membatalkan seluruh skrip bila ada yang tidak sesuai, sehingga database tidak berubah.
do $$
declare
  v_meeting constant uuid := 'fb82b006-b173-4e97-8e18-6988fa6db2c1';
  v_m       public.meetings;
  v_total   integer;
begin
  select * into v_m from public.meetings where id = v_meeting;

  if not found then
    raise exception 'Rapat tidak ditemukan.';
  end if;
  if v_m.title <> 'Mifta cantik' or v_m.classification <> 'rahasia' or v_m.status <> 'dijadwalkan' then
    raise exception 'Rapat berubah dari yang dinilai (judul %, klasifikasi %, status %).', v_m.title, v_m.classification, v_m.status;
  end if;
  if v_m.locked_at is not null then
    raise exception 'Rapat terkunci; tidak dihapus.';
  end if;
  if exists (select 1 from public.action_items where meeting_id = v_meeting)
     or exists (select 1 from public.meeting_minutes where meeting_id = v_meeting)
     or exists (select 1 from public.attachments where meeting_id = v_meeting)
     or exists (select 1 from public.meeting_requests where meeting_id = v_meeting) then
    raise exception 'Rapat ini sudah punya tindak lanjut, notulen, lampiran, atau pengajuan terkait; penghapusan dihentikan.';
  end if;

  select count(*) into v_total from public.meetings;
  delete from public.meetings where id = v_meeting;
  set constraints all immediate;

  if exists (select 1 from public.meetings where id = v_meeting) then
    raise exception 'Rapat tidak berhasil dihapus.';
  end if;
  if (select count(*) from public.meetings) <> v_total - 1 then
    raise exception 'Jumlah rapat tidak sesuai harapan (diharapkan % - 1).', v_total;
  end if;
end $$;

select (select count(*) from public.meetings) as total_rapat,
       (select count(*) from public.meetings where id = 'fb82b006-b173-4e97-8e18-6988fa6db2c1') as rapat_itu_masih_ada,
       (select count(*) from public.meeting_participants where meeting_id = 'fb82b006-b173-4e97-8e18-6988fa6db2c1') as peserta_tersisa;
