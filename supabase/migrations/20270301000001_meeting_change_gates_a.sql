-- Persetujuan penanggung jawab utama, bagian 2 dari 4 (pagar YP003 pada fungsi yang sudah ada; disalin dari definisi terbarunya, hanya pemeriksaan YP003 yang ditambahkan).
-- Dipecah dari 20270301000000 supaya setiap berkas cukup kecil untuk dikirim lewat jembatan persetujuan. Prasyarat: 20270301000000.

create or replace function public.meeting_set_attendance(p_meeting uuid, p_user uuid, p_status text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m   public.meetings;
  v_old text;
begin
  if v_uid is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;

  select * into v_m from public.meetings where id = p_meeting for update;

  -- Tanpa notulis, "v_m.notetaker_id = v_uid" bernilai NULL dan seluruh syarat menjadi NULL, sehingga penolakan tidak pernah
  -- terjadi: peserta mana pun dapat mengisi kehadiran orang lain. coalesce membuat "tidak diketahui" berarti ditolak.
  -- Tiga tingkat: penanggung jawab utama mengubah semua status; penanggung jawab biasa dan moderator mengubah status peserta yang BUKAN
  -- penanggung jawab atau moderator; selain itu hanya mengisi kehadirannya SENDIRI satu kali, lalu terkunci (divalidasi pihak yang berwenang).
  if not coalesce(public.can_manage_attendance_of(p_meeting, p_user), false) then
    if p_user is distinct from v_uid then
      raise exception 'Hanya penanggung jawab utama yang dapat mengubah kehadiran penanggung jawab lain dan moderator; kehadiran peserta lain diubah penanggung jawab atau moderator.' using errcode = '42501';
    end if;
    if p_status is not distinct from 'Belum konfirmasi'
       or not exists (select 1 from public.meeting_participants mp
                       where mp.meeting_id = p_meeting and mp.user_id = v_uid and mp.attendance_status = 'Belum konfirmasi') then
      raise exception 'Kehadiran Anda sudah disimpan dan terkunci. Hanya penanggung jawab utama (untuk penanggung jawab dan moderator) atau penanggung jawab dan moderator (untuk peserta lain) yang dapat mengubahnya.' using errcode = '42501';
    end if;
  end if;
  -- Perubahan atas orang lain oleh penanggung jawab biasa atau moderator menunggu persetujuan penanggung jawab utama.
  if p_user is distinct from v_uid and public.meeting_approval_bound(p_meeting) then
    raise exception 'Perubahan ini memerlukan persetujuan penanggung jawab utama.' using errcode = 'YP003';
  end if;
  if v_m.status = 'dibatalkan' then
    raise exception 'Rapat sudah dibatalkan.' using errcode = '55000';
  end if;

  select mp.attendance_status into v_old
    from public.meeting_participants mp
   where mp.meeting_id = p_meeting and mp.user_id = p_user
   for update;

  if not found then
    raise exception 'Pengguna bukan peserta rapat ini.' using errcode = 'P0002';
  end if;

  if char_length(coalesce(p_note, '')) > 500 then
    raise exception 'Catatan ketidakhadiran maksimal 500 karakter.' using errcode = '22023';
  end if;

  -- Status yang sah divalidasi trigger meeting_participants_guard (app_settings.attendance_statuses).
  update public.meeting_participants
     set attendance_status = p_status, responded_at = now(),
         absence_note = case when p_note is null then absence_note else nullif(btrim(p_note), '') end
   where meeting_id = p_meeting and user_id = p_user;

  perform public.write_audit(
    'Ubah', 'Kehadiran Rapat', public.meeting_label(v_m.classification, v_m.title),
    'Kehadiran diperbarui.',
    jsonb_build_array(jsonb_build_object('field', 'Status kehadiran', 'before', v_old, 'after', p_status))
  );
end;
$$;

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

  -- Kehadiran (status dan alasan) per baris: penanggung jawab utama untuk siapa pun; penanggung jawab biasa dan moderator untuk peserta yang bukan
  -- penanggung jawab atau moderator; selain itu hanya barisnya SENDIRI satu kali (dari "Belum konfirmasi"). Peserta baru masuk "Belum konfirmasi".
  if exists (
    select 1 from jsonb_array_elements(p_rows) as e
     where (exists (select 1 from public.meeting_participants mp
                     where mp.meeting_id = p_meeting and mp.user_id = (e ->> 'user_id')::uuid
                       and (mp.attendance_status is distinct from e ->> 'attendance_status'
                            or (e ? 'absence_note' and mp.absence_note is distinct from nullif(btrim(e ->> 'absence_note'), ''))))
            or (not exists (select 1 from public.meeting_participants mp where mp.meeting_id = p_meeting and mp.user_id = (e ->> 'user_id')::uuid)
                and e ->> 'attendance_status' is distinct from 'Belum konfirmasi'))
       and not coalesce(public.can_manage_attendance_of(p_meeting, (e ->> 'user_id')::uuid), false)
       and not ((e ->> 'user_id')::uuid = v_uid
                and e ->> 'attendance_status' is distinct from 'Belum konfirmasi'
                and exists (select 1 from public.meeting_participants mp
                             where mp.meeting_id = p_meeting and mp.user_id = v_uid and mp.attendance_status = 'Belum konfirmasi'))
  ) then
    raise exception 'Hanya penanggung jawab utama yang dapat mengubah kehadiran penanggung jawab lain dan moderator; kehadiran peserta lain diubah penanggung jawab atau moderator.' using errcode = '42501';
  end if;
  -- Perubahan atas orang lain (kehadiran, tambah, atau keluarkan) oleh penanggung jawab biasa atau moderator menunggu persetujuan penanggung jawab utama.
  if public.meeting_approval_bound(p_meeting) and (
       exists (select 1 from jsonb_array_elements(p_rows) as e
                where (e ->> 'user_id')::uuid <> v_uid
                  and (exists (select 1 from public.meeting_participants mp
                                where mp.meeting_id = p_meeting and mp.user_id = (e ->> 'user_id')::uuid
                                  and (mp.attendance_status is distinct from e ->> 'attendance_status'
                                       or (e ? 'absence_note' and mp.absence_note is distinct from nullif(btrim(e ->> 'absence_note'), ''))))
                       or not exists (select 1 from public.meeting_participants mp where mp.meeting_id = p_meeting and mp.user_id = (e ->> 'user_id')::uuid)))
       or exists (select 1 from public.meeting_participants mp
                   where mp.meeting_id = p_meeting and mp.user_id <> v_uid
                     and not exists (select 1 from jsonb_array_elements(p_rows) as e where (e ->> 'user_id')::uuid = mp.user_id))
     ) then
    raise exception 'Perubahan ini memerlukan persetujuan penanggung jawab utama.' using errcode = 'YP003';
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

  -- Status dan catatan diubah dalam SATU pernyataan agar pemicu aturan kehadiran melihat keduanya.
  select count(*) filter (where mp.attendance_status is distinct from e ->> 'attendance_status'),
         count(*) filter (where e ? 'absence_note' and mp.absence_note is distinct from nullif(btrim(e ->> 'absence_note'), ''))
    into v_changed, v_notes
    from jsonb_array_elements(p_rows) as e
    join public.meeting_participants mp on mp.meeting_id = p_meeting and mp.user_id = (e ->> 'user_id')::uuid;

  update public.meeting_participants mp
     set attendance_status = e ->> 'attendance_status',
         responded_at = case when mp.attendance_status is distinct from e ->> 'attendance_status' then now() else mp.responded_at end,
         absence_note = case when e ? 'absence_note' then nullif(btrim(e ->> 'absence_note'), '') else mp.absence_note end
    from jsonb_array_elements(p_rows) as e
   where mp.meeting_id = p_meeting and mp.user_id = (e ->> 'user_id')::uuid
     and (mp.attendance_status is distinct from e ->> 'attendance_status'
          or (e ? 'absence_note' and mp.absence_note is distinct from nullif(btrim(e ->> 'absence_note'), '')));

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

