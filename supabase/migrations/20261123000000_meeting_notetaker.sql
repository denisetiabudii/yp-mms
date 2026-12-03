-- =====================================================================
-- YP-MMS — modul rapat: tetapkan atau ganti notulis
-- Prasyarat: 20261117000000, 20261121000000.
--
-- Acuan perilaku: Mode Demo (assignNotetaker).
--   * Notulis dapat ditetapkan atau diganti kapan pun selama rapat belum dibatalkan (juga saat berlangsung/selesai),
--     hanya oleh pengelola rapat pada cakupannya. meeting_save tetap terkunci setelah rapat dimulai.
--   * Notulis baru harus pengguna aktif dan otomatis menjadi peserta; notulis lama tetap peserta.
--   * Versi yang diharapkan (konflik: YP001), baris dikunci, audit dalam transaksi yang sama.
-- Perbedaan yang disengaja: audit produksi tidak memuat nama orang (keputusan audit tanpa isi); belum ada notifikasi.
-- Tidak ada perubahan tabel atau data; hanya satu fungsi baru.
-- =====================================================================

begin;

do $guard$
begin
  if to_regprocedure('public.can_manage_meeting(uuid)') is null
     or to_regprocedure('public.meeting_assert_active(uuid, text)') is null then
    raise exception 'Fungsi rapat belum ada; terapkan 20261117000000 lebih dahulu.';
  end if;
end
$guard$;

create function public.meeting_set_notetaker(p_meeting uuid, p_expected_version integer, p_notetaker uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m   public.meetings;
  v_new integer;
begin
  if v_uid is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;
  if not public.can_manage_meeting(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select * into v_m from public.meetings where id = p_meeting for update;

  if v_m.status = 'dibatalkan' then
    raise exception 'Rapat ini sudah dibatalkan.' using errcode = '55000';
  end if;
  if p_expected_version is distinct from v_m.row_version then
    raise exception 'Data rapat sudah berubah oleh pengguna lain. Muat ulang lalu coba lagi.' using errcode = 'YP001';
  end if;

  perform public.meeting_assert_active(p_notetaker, 'Notulis');

  if p_notetaker is not distinct from v_m.notetaker_id then
    raise exception 'Notulis tidak berubah.' using errcode = '22023';
  end if;

  update public.meetings set notetaker_id = p_notetaker where id = p_meeting returning row_version into v_new;

  if p_notetaker is not null then
    insert into public.meeting_participants (meeting_id, user_id)
    values (p_meeting, p_notetaker)
    on conflict (meeting_id, user_id) do nothing;
  end if;

  perform public.write_audit(
    'Ubah', 'Rapat', public.meeting_label(v_m.classification, v_m.title),
    case when p_notetaker is null then 'Notulis dihapus dari rapat.' else 'Notulis ditetapkan.' end,
    jsonb_build_array(
      jsonb_build_object('field', 'ID rapat', 'before', null, 'after', p_meeting::text),
      jsonb_build_object('field', 'Notulis', 'before', null, 'after', 'diubah')
    )
  );

  return v_new;
end;
$$;

revoke all on function public.meeting_set_notetaker(uuid, integer, uuid) from public, anon;
grant execute on function public.meeting_set_notetaker(uuid, integer, uuid) to authenticated;

commit;

-- =====================================================================
-- ROLLBACK MANUAL (hanya bila diminta):
--   drop function public.meeting_set_notetaker(uuid, integer, uuid);
-- Notulis yang sudah diganti tidak dikembalikan.
-- =====================================================================
