-- =====================================================================
-- YP-MMS — modul rapat: catatan ketidakhadiran (FR-006)
-- Prasyarat: fungsi daftar peserta terbaru (20261124000000). Kolom absence_note sudah ada sejak skema inti; sebelumnya
-- tidak ada jalur tulis yang mengisinya.
--
-- Acuan perilaku: Mode Demo (saveRoster): catatan paling banyak 500 karakter; peserta hanya barisnya sendiri,
-- notulis dan pengelola semua baris; terlihat oleh siapa pun yang boleh melihat rapatnya. Siapa yang seharusnya
-- membaca catatan masih keputusan terbuka (N10). Isi catatan tidak pernah masuk audit (hanya jumlahnya).
-- meeting_save_roster diganti HANYA untuk menyimpan catatan; aturan lainnya sama.
-- =====================================================================

begin;

create or replace function public.meeting_save_roster(p_meeting uuid, p_expected_version integer, p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := (select auth.uid());
  v_m         public.meetings;
  v_manager   boolean;
  v_notetaker boolean;
  v_ids       uuid[];
  v_current   uuid[];
  v_required  uuid;
  v_added     integer;
  v_removed   integer;
  v_changed   integer;
  v_notes     integer;
  v_new       integer;
begin
  if v_uid is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;

  select * into v_m from public.meetings where id = p_meeting for update;

  v_manager := public.can_manage_meeting(p_meeting);
  v_notetaker := v_m.notetaker_id is not distinct from v_uid;
  select coalesce(array_agg(mp.user_id), '{}') into v_current from public.meeting_participants mp where mp.meeting_id = p_meeting;

  if not (v_manager or v_notetaker or v_uid = any (v_current)) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if v_m.status = 'dibatalkan' then
    raise exception 'Rapat sudah dibatalkan.' using errcode = '55000';
  end if;
  if p_expected_version is distinct from v_m.row_version then
    raise exception 'Data rapat sudah berubah oleh pengguna lain. Muat ulang lalu coba lagi.' using errcode = 'YP001';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 500 then
    raise exception 'Daftar peserta tidak valid.' using errcode = '22023';
  end if;

  select coalesce(array_agg(distinct (e ->> 'user_id')::uuid), '{}') into v_ids from jsonb_array_elements(p_rows) as e;

  if array_length(v_ids, 1) is distinct from jsonb_array_length(p_rows) then
    raise exception 'Daftar peserta tidak valid.' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_rows) as e
     where not exists (
       select 1 from public.app_settings s, jsonb_array_elements_text(s.value) v
        where s.key = 'attendance_statuses' and v = e ->> 'attendance_status')
  ) then
    raise exception 'Status kehadiran tidak dikenal.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_ids) as u where not (u = any (v_current))
             and not exists (select 1 from public.profiles p where p.id = u and p.is_active)) then
    raise exception 'Peserta harus pengguna aktif.' using errcode = '22023';
  end if;

  if exists (select 1 from jsonb_array_elements(p_rows) as e where char_length(coalesce(e ->> 'absence_note', '')) > 500) then
    raise exception 'Catatan ketidakhadiran maksimal 500 karakter.' using errcode = '22023';
  end if;

  foreach v_required in array array[v_m.leader_id, v_m.notetaker_id, v_m.moderator_id] loop
    if v_required is not null and not (v_required = any (v_ids)) then
      raise exception 'Pimpinan, notulis, dan moderator rapat tidak dapat dikeluarkan dari daftar peserta.' using errcode = '22023';
    end if;
  end loop;

  -- Bukan pengelola: keanggotaan tidak boleh berubah; peserta biasa hanya boleh mengubah barisnya sendiri.
  if not v_manager then
    if exists (select 1 from unnest(v_ids) as u where not (u = any (v_current)))
       or exists (select 1 from unnest(v_current) as u where not (u = any (v_ids))) then
      raise exception 'Tidak berwenang.' using errcode = '42501';
    end if;
    if not v_notetaker and exists (
      select 1 from jsonb_array_elements(p_rows) as e
        join public.meeting_participants mp on mp.meeting_id = p_meeting and mp.user_id = (e ->> 'user_id')::uuid
       where mp.user_id <> v_uid
         and (mp.attendance_status is distinct from e ->> 'attendance_status'
              or (e ? 'absence_note' and mp.absence_note is distinct from nullif(btrim(e ->> 'absence_note'), '')))
    ) then
      raise exception 'Tidak berwenang.' using errcode = '42501';
    end if;
  end if;

  -- Setelah rapat dimulai atau selesai, hanya kehadiran yang boleh diisi; keanggotaan tidak berubah.
  if v_m.status <> 'dijadwalkan'
     and (exists (select 1 from unnest(v_ids) as u where not (u = any (v_current)))
          or exists (select 1 from unnest(v_current) as u where not (u = any (v_ids)))) then
    raise exception 'Peserta tidak dapat ditambah atau dihapus setelah rapat dimulai; hanya kehadiran yang dapat diisi.' using errcode = '55000';
  end if;

  if v_m.classification = 'rahasia'
     and v_uid = any (v_current) and not (v_uid = any (v_ids))
     and not exists (select 1 from public.meeting_access ma where ma.meeting_id = p_meeting and ma.user_id = v_uid) then
    raise exception 'Pengelola rapat Rahasia tidak boleh menghapus dirinya sendiri dari peserta tanpa izin akses.' using errcode = '22023';
  end if;

  delete from public.meeting_participants mp where mp.meeting_id = p_meeting and not (mp.user_id = any (v_ids));
  get diagnostics v_removed = row_count;

  update public.meeting_participants mp
     set attendance_status = e ->> 'attendance_status', responded_at = now()
    from jsonb_array_elements(p_rows) as e
   where mp.meeting_id = p_meeting and mp.user_id = (e ->> 'user_id')::uuid
     and mp.attendance_status is distinct from e ->> 'attendance_status';
  get diagnostics v_changed = row_count;

  -- Catatan hanya berubah bila baris mengirim kuncinya; baris tanpa kunci mempertahankan catatan lama.
  update public.meeting_participants mp
     set absence_note = nullif(btrim(e ->> 'absence_note'), '')
    from jsonb_array_elements(p_rows) as e
   where mp.meeting_id = p_meeting and mp.user_id = (e ->> 'user_id')::uuid
     and e ? 'absence_note' and mp.absence_note is distinct from nullif(btrim(e ->> 'absence_note'), '');
  get diagnostics v_notes = row_count;

  insert into public.meeting_participants (meeting_id, user_id, attendance_status, responded_at, absence_note)
  select p_meeting, (e ->> 'user_id')::uuid, e ->> 'attendance_status',
         case when e ->> 'attendance_status' = 'Belum konfirmasi' then null else now() end,
         nullif(btrim(e ->> 'absence_note'), '')
    from jsonb_array_elements(p_rows) as e
   where not exists (select 1 from public.meeting_participants mp where mp.meeting_id = p_meeting and mp.user_id = (e ->> 'user_id')::uuid);
  get diagnostics v_added = row_count;

  -- Sama dengan Demo: tanpa perubahan berarti tidak ada versi baru dan tidak ada audit.
  if v_added = 0 and v_removed = 0 and v_changed = 0 and v_notes = 0 then
    return v_m.row_version;
  end if;

  update public.meetings set row_version = row_version where id = p_meeting returning row_version into v_new;

  perform public.write_audit(
    'Ubah', 'Peserta Rapat', public.meeting_label(v_m.classification, v_m.title), 'Daftar peserta dan kehadiran diperbarui.',
    jsonb_build_array(
      jsonb_build_object('field', 'ID rapat', 'before', null, 'after', p_meeting::text),
      jsonb_build_object('field', 'Peserta ditambah', 'before', null, 'after', v_added::text),
      jsonb_build_object('field', 'Peserta dihapus', 'before', null, 'after', v_removed::text),
      jsonb_build_object('field', 'Kehadiran diubah', 'before', null, 'after', v_changed::text),
      jsonb_build_object('field', 'Catatan diubah', 'before', null, 'after', v_notes::text)
    )
  );

  perform public.notify_meeting(p_meeting, (select array_agg(u) from unnest(v_ids) as u where not (u = any (v_current))),
    'undangan', 'Anda diundang ke rapat "' || v_m.title || '".');

  return v_new;
end;
$$;

-- Penanda bagi aplikasi: sebelum migrasi ini catatan yang dikirim diabaikan, sehingga isiannya tidak boleh ditampilkan.
create function public.attendance_note_supported()
returns boolean
language sql
immutable
set search_path = ''
as $$ select true; $$;

revoke all on function public.attendance_note_supported() from public, anon;
grant execute on function public.attendance_note_supported() to authenticated;

commit;

-- =====================================================================
-- ROLLBACK MANUAL: jalankan ulang definisi meeting_save_roster dari 20261124000000 (catatan tersimpan tetap ada),
--   lalu drop function public.attendance_note_supported().
-- =====================================================================
