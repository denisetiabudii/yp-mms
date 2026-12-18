-- Penetapan notulis diperiksa database, bukan hanya daftar pilihan di layar (2026-12-18; celah B5 pada panduan uji serangan).
--   * CEO dan Super Admin tidak dapat menjadi notulis.
--   * Notulis harus berada di unit rapat, di bawahnya, atau di tingkat atasnya.
--   * Rapat Internal dan Rahasia: notulis dipilih dari peserta yang sudah diundang.
-- Prasyarat: 20270224000000 (dan user_in_meeting_scope dari 20270223000000).

create or replace function public.meeting_set_notetaker(p_meeting uuid, p_expected_version integer, p_notetaker uuid)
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

  -- Wewenang diperiksa LAGI setelah baris terkunci: tanggung jawab dapat dicabut selagi permintaan ini menunggu.
  if not public.can_manage_meeting(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  if v_m.status = 'dibatalkan' then
    raise exception 'Rapat ini sudah dibatalkan.' using errcode = '55000';
  end if;
  if p_expected_version is distinct from v_m.row_version then
    raise exception 'Data rapat sudah berubah oleh pengguna lain. Muat ulang lalu coba lagi.' using errcode = 'YP001';
  end if;

  perform public.meeting_assert_active(p_notetaker, 'Notulis');

  if p_notetaker is not null then
    -- Sama dengan pilihan di layar, tetapi kini ditegakkan database (celah B5 pada panduan uji serangan).
    if exists (select 1 from public.profiles p where p.id = p_notetaker and p.role in ('ceo', 'super_admin')) then
      raise exception 'CEO dan Super Admin tidak dapat menjadi notulis.' using errcode = '22023';
    end if;
    if not public.user_in_meeting_scope(p_notetaker, v_m.org_node_id) then
      raise exception 'Notulis harus berada di unit rapat ini, di bawahnya, atau di tingkat atasnya.' using errcode = '22023';
    end if;
    if v_m.classification <> 'umum'
       and not exists (select 1 from public.meeting_participants mp where mp.meeting_id = p_meeting and mp.user_id = p_notetaker) then
      raise exception 'Pada rapat Internal dan Rahasia, notulis dipilih dari peserta yang sudah diundang.' using errcode = '22023';
    end if;
  end if;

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

  perform public.notify_meeting(p_meeting, array[p_notetaker], 'undangan', 'Anda ditetapkan sebagai notulis rapat "' || v_m.title || '".');

  return v_new;
end;
$$;

-- ROLLBACK (manual): jalankan ulang meeting_set_notetaker dari 20261129000000.
