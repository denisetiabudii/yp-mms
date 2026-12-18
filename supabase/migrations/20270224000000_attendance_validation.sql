-- Kehadiran diisi sendiri harus divalidasi penanggung jawab rapat (2026-12-18, keputusan pemilik).
--   * Peserta tetap dapat mengisi kehadirannya sendiri, tetapi "Hadir", "Online", atau "Terlambat" baru DIHITUNG untuk membaca notulen Rahasia,
--     menulis notulen, dan menjadi pimpinan pengganti setelah divalidasi penanggung jawab (can_manage_access).
--   * Bila yang mengisi adalah penanggung jawab sendiri (juga lewat daftar peserta), atau jalur sistem tanpa pengguna, otomatis sah.
--   * Kehadiran yang sudah ada sebelum migrasi ini dianggap sah. Status Izin, Sakit, Tidak hadir tidak memerlukan validasi.
-- Prasyarat: 20270223000000.

alter table public.meeting_participants
  add column if not exists attendance_confirmed_by uuid references public.profiles (id) on delete set null,
  add column if not exists attendance_confirmed_at timestamptz;

update public.meeting_participants
   set attendance_confirmed_at = coalesce(responded_at, created_at)
 where attendance_status in ('Hadir', 'Online', 'Terlambat') and attendance_confirmed_at is null;

create or replace function public.meeting_participants_confirm()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if tg_op = 'UPDATE' and new.attendance_status is not distinct from old.attendance_status then
    return new;
  end if;

  if new.attendance_status not in ('Hadir', 'Online', 'Terlambat') then
    new.attendance_confirmed_by := null;
    new.attendance_confirmed_at := null;
  elsif v_uid is null or public.can_manage_access(new.meeting_id) then
    new.attendance_confirmed_by := v_uid;
    new.attendance_confirmed_at := now();
  else
    new.attendance_confirmed_by := null;
    new.attendance_confirmed_at := null;
  end if;

  return new;
end;
$$;

revoke all on function public.meeting_participants_confirm() from public, anon, authenticated;

create or replace trigger meeting_participants_confirm_attendance
  before insert or update of attendance_status on public.meeting_participants
  for each row execute function public.meeting_participants_confirm();

create or replace function public.attendance_confirmed(p_meeting uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.meeting_participants mp
                  where mp.meeting_id = p_meeting and mp.user_id = p_user
                    and mp.attendance_status in ('Hadir', 'Online', 'Terlambat') and mp.attendance_confirmed_at is not null);
$$;

revoke all on function public.attendance_confirmed(uuid, uuid) from public, anon, authenticated;

create or replace function public.meeting_confirm_attendance(p_meeting uuid, p_user uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m   public.meetings;
  v_n   integer;
begin
  if v_uid is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;
  if not public.can_manage_access(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select * into v_m from public.meetings where id = p_meeting for update;

  if v_m.status = 'dibatalkan' then
    raise exception 'Rapat ini sudah dibatalkan.' using errcode = '55000';
  end if;
  if exists (select 1 from public.meeting_minutes mm where mm.meeting_id = p_meeting and mm.status = 'disetujui') then
    raise exception 'Notulen sudah disetujui sehingga daftar hadir terkunci.' using errcode = '55000';
  end if;

  update public.meeting_participants
     set attendance_confirmed_by = v_uid, attendance_confirmed_at = now()
   where meeting_id = p_meeting and attendance_status in ('Hadir', 'Online', 'Terlambat') and attendance_confirmed_at is null
     and (p_user is null or user_id = p_user);
  get diagnostics v_n = row_count;

  if v_n = 0 then
    raise exception 'Tidak ada kehadiran yang menunggu validasi.' using errcode = 'P0002';
  end if;

  perform public.write_audit(
    'Ubah', 'Kehadiran Rapat', public.meeting_label(v_m.classification, v_m.title), 'Kehadiran divalidasi penanggung jawab.',
    jsonb_build_array(jsonb_build_object('field', 'Kehadiran divalidasi', 'before', null, 'after', v_n::text))
  );

  return v_n;
end;
$$;

revoke all on function public.meeting_confirm_attendance(uuid, uuid) from public, anon;
grant execute on function public.meeting_confirm_attendance(uuid, uuid) to authenticated;

create or replace function public.can_view_minute(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.can_view_meeting(p_meeting)
     and exists (
       select 1 from public.meetings m
        where m.id = p_meeting
          and (
            m.classification <> 'rahasia'
            or public.my_role() = 'ceo'
            or m.leader_id = (select auth.uid())
            or (select auth.uid()) = any (m.former_leader_ids)
            or public.attendance_confirmed(m.id, (select auth.uid()))
            or exists (select 1 from public.meeting_access ma where ma.meeting_id = m.id and ma.user_id = (select auth.uid()))
            or exists (select 1 from public.temp_access ta
                        where ta.meeting_id = m.id and ta.requester_id = (select auth.uid()) and ta.status = 'approved' and ta.expires_at > now())
          )
     );
$$;

create or replace function public.can_write_minute(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select public.can_view_meeting(m.id)
       and public.attendance_confirmed(m.id, (select auth.uid()))
       and (
         coalesce(m.notetaker_id = (select auth.uid()), false)
         or (m.classification = 'umum'
             and exists (select 1 from public.user_assignments a join public.positions p on p.id = a.position_id
                          where a.user_id = (select auth.uid()) and lower(btrim(p.name)) = 'notulis'))
       )
      from public.meetings m
     where m.id = p_meeting
  ), false);
$$;

create or replace function public.meeting_replace_absent_leader(p_meeting uuid, p_expected_version integer, p_leader uuid)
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

  select * into v_m from public.meetings where id = p_meeting for update;

  if not public.can_manage_meeting(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if v_m.status = 'dibatalkan' then
    raise exception 'Rapat ini sudah dibatalkan.' using errcode = '55000';
  end if;
  if p_expected_version is distinct from v_m.row_version then
    raise exception 'Data rapat sudah berubah oleh pengguna lain. Muat ulang lalu coba lagi.' using errcode = 'YP001';
  end if;
  if v_m.classification <> 'rahasia' or v_m.leader_id is null or not public.attendance_absent(p_meeting, v_m.leader_id) then
    raise exception 'Penggantian ini hanya untuk rapat Rahasia yang pimpinannya tercatat tidak hadir.' using errcode = '55000';
  end if;
  if exists (select 1 from public.meeting_minutes mm where mm.meeting_id = p_meeting and mm.status = 'disetujui') then
    raise exception 'Notulen sudah disetujui.' using errcode = '55000';
  end if;

  perform public.meeting_assert_active(p_leader, 'Pimpinan rapat');

  if not public.attendance_confirmed(p_meeting, p_leader) then
    raise exception 'Pimpinan pengganti harus peserta yang tercatat hadir dan sudah divalidasi.' using errcode = '22023';
  end if;

  update public.meetings set leader_id = p_leader where id = p_meeting returning row_version into v_new;

  perform public.write_audit(
    'Ubah', 'Rapat', public.meeting_label(v_m.classification, v_m.title), 'Pimpinan rapat yang tidak hadir diganti.',
    jsonb_build_array(jsonb_build_object('field', 'ID rapat', 'before', null, 'after', p_meeting::text))
  );
  perform public.notify_meeting(p_meeting, array[p_leader], 'undangan', 'Anda ditetapkan sebagai pimpinan rapat "' || v_m.title || '".');

  return v_new;
end;
$$;

-- ROLLBACK (manual): jalankan ulang can_view_minute (20270221000000), can_write_minute (20270221000000), meeting_replace_absent_leader (20270220000000);
-- hapus pemicu meeting_participants_confirm_attendance, fungsi meeting_participants_confirm, attendance_confirmed, meeting_confirm_attendance;
-- hapus kolom attendance_confirmed_by dan attendance_confirmed_at.
