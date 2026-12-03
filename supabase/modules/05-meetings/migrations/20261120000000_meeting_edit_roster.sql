-- =====================================================================
-- YP-MMS — modul rapat: simpan perubahan rapat dan daftar peserta secara utuh
-- Prasyarat: 20261116000000, 20261117000000 (fungsi rapat), urutan setelah 20261119000000.
--
-- Acuan perilaku: Mode Demo (updateMeeting dan saveRoster), diwujudkan dengan arsitektur database:
--   * meeting_save: data rapat, peserta, dan agenda dalam SATU transaksi, dengan versi yang diharapkan.
--   * meeting_save_roster: keanggotaan dan kehadiran dalam satu transaksi, dengan versi yang diharapkan.
--   * Alasan perubahan disimpan di meeting_change_history (terlihat sesuai keterlihatan rapat), TIDAK di audit.
--   * Audit: label netral untuk Rahasia, memuat ID rapat; tanpa judul lama, jadwal, nama, atau teks bebas.
--   * meeting_update dan meeting_set_roster lama dicabut dari klien agar aturan di atas tidak dapat dilewati.
-- Perbedaan yang disengaja/diketahui terhadap Demo: jam selesai wajib; belum ada notifikasi; catatan
-- ketidakhadiran tidak ditulis; daftar peserta hanya dapat diubah saat rapat masih dijadwalkan; moderator
-- tetap wajib menjadi peserta (perilaku fungsi produksi sebelumnya).
-- =====================================================================

begin;

-- 1. Riwayat perubahan rapat (hanya-tambah; ditulis fungsi) -----------------------------------
create table public.meeting_change_history (
  id             bigint generated always as identity primary key,
  meeting_id     uuid not null references public.meetings (id) on delete cascade,
  at             timestamptz not null default now(),
  actor_id       uuid not null,
  changed_fields text[] not null,
  reason         text not null check (char_length(btrim(reason)) between 5 and 2000)
);

create index meeting_change_history_meeting_idx on public.meeting_change_history (meeting_id, at desc);

comment on table public.meeting_change_history is 'Riwayat perubahan jadwal/klasifikasi beserta alasannya. Dibaca sesuai keterlihatan rapat; ditulis meeting_save().';

create or replace function public.meeting_change_history_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Riwayat perubahan rapat tidak dapat diubah.';
end;
$$;

create trigger meeting_change_history_no_change
  before update on public.meeting_change_history
  for each row execute function public.meeting_change_history_immutable();

alter table public.meeting_change_history enable row level security;

create policy "meeting_change_history_select" on public.meeting_change_history
  for select to authenticated using ((select public.can_view_meeting(meeting_id)));

revoke all on public.meeting_change_history from anon, authenticated;
grant select on public.meeting_change_history to authenticated;

-- 2. meeting_save (padanan updateMeeting Demo) ----------------------------------------------
create or replace function public.meeting_save(
  p_meeting          uuid,
  p_expected_version integer,
  p_reason           text,
  p_title            text,
  p_purpose          text,
  p_type_code        text,
  p_org_node         uuid,
  p_classification   public.meeting_classification,
  p_mode             public.meeting_mode,
  p_location         text,
  p_url              text,
  p_starts           timestamptz,
  p_ends             timestamptz,
  p_leader           uuid,
  p_notetaker        uuid,
  p_moderator        uuid,
  p_participants     uuid[],
  p_agendas          jsonb
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := (select auth.uid());
  v_m        public.meetings;
  v_type     uuid;
  v_people   uuid[];
  v_user     uuid;
  v_item     jsonb;
  v_topic    text;
  v_owner    uuid;
  v_duration integer;
  v_pos      integer := 0;
  v_old_ag   jsonb;
  v_new_ag   jsonb := '[]'::jsonb;
  v_fields   text[] := '{}';
  v_sched    boolean;
  v_class    boolean;
  v_added    integer;
  v_removed  integer;
  v_changes  jsonb;
  v_field    text;
  v_label    text;
  v_new      integer;
  v_location text := nullif(btrim(coalesce(p_location, '')), '');
  v_url      text := nullif(btrim(coalesce(p_url, '')), '');
  v_purpose  text := nullif(btrim(coalesce(p_purpose, '')), '');
begin
  if v_uid is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;
  if not public.can_manage_meeting(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select * into v_m from public.meetings where id = p_meeting for update;

  if v_m.status <> 'dijadwalkan' then
    raise exception 'Hanya rapat yang masih dijadwalkan yang dapat diubah.' using errcode = '55000';
  end if;
  if p_expected_version is distinct from v_m.row_version then
    raise exception 'Data rapat sudah berubah oleh pengguna lain. Muat ulang lalu coba lagi.' using errcode = '40001';
  end if;
  if p_org_node is distinct from v_m.org_node_id and not public.can_create_meeting_at(p_org_node) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select t.id into v_type from public.meeting_types t where t.code = p_type_code and (t.is_active or t.id = v_m.meeting_type_id);

  if v_type is null then
    raise exception 'Jenis rapat tidak dikenal.' using errcode = '22023';
  end if;
  if p_classification is null or p_mode is null then
    raise exception 'Klasifikasi dan pelaksanaan wajib diisi.' using errcode = '22023';
  end if;

  perform public.meeting_text_ok(p_title, p_location, p_url, p_mode);

  if p_starts is null or p_ends is null or p_ends <= p_starts then
    raise exception 'Waktu selesai harus setelah waktu mulai.' using errcode = '22023';
  end if;
  if char_length(coalesce(p_purpose, '')) > 2000 then
    raise exception 'Tujuan rapat maksimal 2000 karakter.' using errcode = '22023';
  end if;
  if p_leader is null then
    raise exception 'Pimpinan rapat wajib dipilih.' using errcode = '22023';
  end if;
  if p_agendas is null or jsonb_typeof(p_agendas) <> 'array' or jsonb_array_length(p_agendas) not between 1 and 100 then
    raise exception 'Minimal satu agenda harus diisi.' using errcode = '22023';
  end if;
  if coalesce(array_length(p_participants, 1), 0) > 500 then
    raise exception 'Peserta terlalu banyak.' using errcode = '22023';
  end if;

  perform public.meeting_assert_active(p_leader, 'Pimpinan rapat');
  perform public.meeting_assert_active(p_notetaker, 'Notulis');
  perform public.meeting_assert_active(p_moderator, 'Moderator');

  -- Pimpinan, notulis, dan moderator selalu menjadi peserta; tanpa duplikat.
  select coalesce(array_agg(distinct u), '{}')
    into v_people
    from unnest(coalesce(p_participants, '{}') || p_leader
                || coalesce(array[p_notetaker], '{}') || coalesce(array[p_moderator], '{}')) as u
   where u is not null;

  foreach v_user in array v_people loop
    perform public.meeting_assert_active(v_user, 'Peserta');
  end loop;

  -- Agenda baru (urutan = posisi).
  for v_item in select * from jsonb_array_elements(p_agendas) loop
    v_topic := btrim(coalesce(v_item ->> 'topic', ''));
    v_owner := nullif(v_item ->> 'owner_id', '')::uuid;
    v_duration := nullif(v_item ->> 'duration_minutes', '')::integer;

    if char_length(v_topic) not between 2 and 200 then
      raise exception 'Topik agenda harus 2-200 karakter.' using errcode = '22023';
    end if;
    if v_owner is not null and not exists (select 1 from public.profiles p where p.id = v_owner) then
      raise exception 'Pemilik agenda tidak ditemukan.' using errcode = '22023';
    end if;
    if v_duration is not null and v_duration not between 1 and 1440 then
      raise exception 'Durasi agenda tidak valid.' using errcode = '22023';
    end if;

    v_pos := v_pos + 1;
    v_new_ag := v_new_ag || jsonb_build_array(jsonb_build_object('position', v_pos, 'topic', v_topic, 'owner_id', v_owner, 'duration_minutes', v_duration));
  end loop;

  select coalesce(jsonb_agg(jsonb_build_object('position', a.position, 'topic', a.topic, 'owner_id', a.owner_id, 'duration_minutes', a.duration_minutes) order by a.position), '[]'::jsonb)
    into v_old_ag
    from public.meeting_agendas a
   where a.meeting_id = p_meeting;

  if btrim(p_title) is distinct from v_m.title then v_fields := v_fields || 'Judul'::text; end if;
  if v_purpose is distinct from v_m.purpose then v_fields := v_fields || 'Tujuan'::text; end if;
  if v_type is distinct from v_m.meeting_type_id then v_fields := v_fields || 'Jenis'::text; end if;
  if p_org_node is distinct from v_m.org_node_id then v_fields := v_fields || 'Unit'::text; end if;
  if (p_starts at time zone 'Asia/Jakarta')::date is distinct from (v_m.starts_at at time zone 'Asia/Jakarta')::date then v_fields := v_fields || 'Tanggal'::text; end if;
  if (p_starts at time zone 'Asia/Jakarta')::time is distinct from (v_m.starts_at at time zone 'Asia/Jakarta')::time
     or (p_ends - p_starts) is distinct from (v_m.ends_at - v_m.starts_at) then v_fields := v_fields || 'Waktu'::text; end if;
  if p_mode is distinct from v_m.mode then v_fields := v_fields || 'Pelaksanaan'::text; end if;
  if v_location is distinct from v_m.location then v_fields := v_fields || 'Lokasi'::text; end if;
  if v_url is distinct from v_m.meeting_url then v_fields := v_fields || 'Tautan'::text; end if;
  if p_leader is distinct from v_m.leader_id then v_fields := v_fields || 'Pimpinan'::text; end if;
  if p_notetaker is distinct from v_m.notetaker_id then v_fields := v_fields || 'Notulis'::text; end if;
  if p_moderator is distinct from v_m.moderator_id then v_fields := v_fields || 'Moderator'::text; end if;
  if p_classification is distinct from v_m.classification then v_fields := v_fields || 'Klasifikasi'::text; end if;
  if v_new_ag is distinct from v_old_ag then v_fields := v_fields || 'Agenda'::text; end if;

  -- Sama dengan Demo: alasan wajib bila jadwal/pelaksanaan/tempat atau klasifikasi berubah.
  v_sched := p_starts is distinct from v_m.starts_at or p_ends is distinct from v_m.ends_at
          or p_mode is distinct from v_m.mode or v_location is distinct from v_m.location or v_url is distinct from v_m.meeting_url;
  v_class := p_classification is distinct from v_m.classification;

  if (v_sched or v_class) and char_length(btrim(coalesce(p_reason, ''))) < 5 then
    raise exception 'Alasan perubahan wajib diisi (minimal 5 karakter).' using errcode = '22023';
  end if;
  if char_length(coalesce(p_reason, '')) > 2000 then
    raise exception 'Alasan perubahan maksimal 2000 karakter.' using errcode = '22023';
  end if;

  if p_classification = 'rahasia'
     and not (v_uid = any (v_people)
              or exists (select 1 from public.meeting_access ma where ma.meeting_id = p_meeting and ma.user_id = v_uid)) then
    raise exception 'Pengubah rapat Rahasia harus tetap terlibat atau memiliki izin akses.' using errcode = '22023';
  end if;

  update public.meetings
     set title = btrim(p_title),
         purpose = v_purpose,
         meeting_type_id = v_type,
         org_node_id = p_org_node,
         classification = p_classification,
         mode = p_mode,
         location = v_location,
         meeting_url = v_url,
         starts_at = p_starts,
         ends_at = p_ends,
         leader_id = p_leader,
         notetaker_id = p_notetaker,
         moderator_id = p_moderator
   where id = p_meeting
   returning row_version into v_new;

  -- Peserta: kehadiran yang sudah tercatat dipertahankan.
  delete from public.meeting_participants mp where mp.meeting_id = p_meeting and not (mp.user_id = any (v_people));
  get diagnostics v_removed = row_count;

  insert into public.meeting_participants (meeting_id, user_id)
  select p_meeting, u from unnest(v_people) as u
   where not exists (select 1 from public.meeting_participants mp where mp.meeting_id = p_meeting and mp.user_id = u);
  get diagnostics v_added = row_count;

  -- Agenda hanya ditulis ulang bila berubah, sehingga ID agenda tetap stabil bila tidak.
  if v_new_ag is distinct from v_old_ag then
    delete from public.meeting_agendas a where a.meeting_id = p_meeting;

    insert into public.meeting_agendas (meeting_id, position, topic, owner_id, duration_minutes)
    select p_meeting, (e ->> 'position')::integer, e ->> 'topic', (e ->> 'owner_id')::uuid, (e ->> 'duration_minutes')::integer
      from jsonb_array_elements(v_new_ag) as e;
  end if;

  if v_sched or v_class then
    insert into public.meeting_change_history (meeting_id, actor_id, changed_fields, reason)
    values (p_meeting, v_uid, v_fields, btrim(p_reason));
  end if;

  -- Audit tanpa isi: label netral bila rapat Rahasia sebelum ATAU sesudah perubahan.
  v_label := public.meeting_label(
    case when v_m.classification = 'rahasia' or p_classification = 'rahasia' then 'rahasia'::public.meeting_classification else p_classification end,
    btrim(p_title));

  v_changes := jsonb_build_array(jsonb_build_object('field', 'ID rapat', 'before', null, 'after', p_meeting::text));

  foreach v_field in array v_fields loop
    if v_field = 'Klasifikasi' then
      v_changes := v_changes || jsonb_build_array(jsonb_build_object('field', v_field, 'before', v_m.classification::text, 'after', p_classification::text));
    else
      v_changes := v_changes || jsonb_build_array(jsonb_build_object('field', v_field, 'before', null, 'after', 'diubah'));
    end if;
  end loop;

  if v_added > 0 then
    v_changes := v_changes || jsonb_build_array(jsonb_build_object('field', 'Peserta ditambah', 'before', null, 'after', v_added::text));
  end if;
  if v_removed > 0 then
    v_changes := v_changes || jsonb_build_array(jsonb_build_object('field', 'Peserta dihapus', 'before', null, 'after', v_removed::text));
  end if;

  perform public.write_audit('Ubah', 'Rapat', v_label, 'Rapat diubah.', v_changes);

  return v_new;
end;
$$;

-- 3. meeting_save_roster (padanan saveRoster Demo, tanpa catatan ketidakhadiran) --------------
-- p_rows: [{"user_id": "<uuid>", "attendance_status": "..."}, ...] = daftar peserta LENGKAP.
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
  if v_m.status <> 'dijadwalkan' then
    raise exception 'Daftar peserta hanya dapat diubah pada rapat yang masih dijadwalkan.' using errcode = '55000';
  end if;
  if p_expected_version is distinct from v_m.row_version then
    raise exception 'Data rapat sudah berubah oleh pengguna lain. Muat ulang lalu coba lagi.' using errcode = '40001';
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
       where mp.user_id <> v_uid and mp.attendance_status is distinct from e ->> 'attendance_status'
    ) then
      raise exception 'Tidak berwenang.' using errcode = '42501';
    end if;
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

  insert into public.meeting_participants (meeting_id, user_id, attendance_status, responded_at)
  select p_meeting, (e ->> 'user_id')::uuid, e ->> 'attendance_status',
         case when e ->> 'attendance_status' = 'Belum konfirmasi' then null else now() end
    from jsonb_array_elements(p_rows) as e
   where not exists (select 1 from public.meeting_participants mp where mp.meeting_id = p_meeting and mp.user_id = (e ->> 'user_id')::uuid);
  get diagnostics v_added = row_count;

  -- Sama dengan Demo: tanpa perubahan berarti tidak ada versi baru dan tidak ada audit.
  if v_added = 0 and v_removed = 0 and v_changed = 0 then
    return v_m.row_version;
  end if;

  update public.meetings set row_version = row_version where id = p_meeting returning row_version into v_new;

  perform public.write_audit(
    'Ubah', 'Peserta Rapat', public.meeting_label(v_m.classification, v_m.title), 'Daftar peserta dan kehadiran diperbarui.',
    jsonb_build_array(
      jsonb_build_object('field', 'ID rapat', 'before', null, 'after', p_meeting::text),
      jsonb_build_object('field', 'Peserta ditambah', 'before', null, 'after', v_added::text),
      jsonb_build_object('field', 'Peserta dihapus', 'before', null, 'after', v_removed::text),
      jsonb_build_object('field', 'Kehadiran diubah', 'before', null, 'after', v_changed::text)
    )
  );

  return v_new;
end;
$$;

-- Kehadiran juga diisi lewat meeting_set_attendance (migrasi 9). Setiap perubahan kehadiran menaikkan versi rapat,
-- supaya daftar peserta atau formulir yang dimuat sebelumnya ditolak, bukan menimpa kehadiran yang lebih baru.
create or replace function public.meeting_attendance_bump_version()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.meetings set row_version = row_version where id = new.meeting_id;
  return null;
end;
$$;

create trigger meeting_participants_bump_version
  after update on public.meeting_participants
  for each row when (old.attendance_status is distinct from new.attendance_status)
  execute function public.meeting_attendance_bump_version();

revoke all on function public.meeting_attendance_bump_version() from public, anon, authenticated;

-- 4. Hak akses --------------------------------------------------------------------------------
revoke all on function public.meeting_change_history_immutable() from public, anon, authenticated;
revoke all on function public.meeting_save(uuid, integer, text, text, text, text, uuid, public.meeting_classification, public.meeting_mode, text, text, timestamptz, timestamptz, uuid, uuid, uuid, uuid[], jsonb) from public, anon;
revoke all on function public.meeting_save_roster(uuid, integer, jsonb) from public, anon;
grant execute on function public.meeting_save(uuid, integer, text, text, text, text, uuid, public.meeting_classification, public.meeting_mode, text, text, timestamptz, timestamptz, uuid, uuid, uuid, uuid[], jsonb) to authenticated;
grant execute on function public.meeting_save_roster(uuid, integer, jsonb) to authenticated;

-- Fungsi lama tetap ada tetapi tidak lagi dapat dipanggil klien.
revoke execute on function public.meeting_update(uuid, integer, text, text, text, text, uuid, public.meeting_classification, public.meeting_mode, text, text, timestamptz, timestamptz, uuid, uuid, uuid) from authenticated;
revoke execute on function public.meeting_set_roster(uuid, uuid[]) from authenticated;

commit;

-- =====================================================================
-- ROLLBACK MANUAL (hanya bila diminta):
--   begin;
--   grant execute on function public.meeting_update(uuid,integer,text,text,text,text,uuid,public.meeting_classification,public.meeting_mode,text,text,timestamptz,timestamptz,uuid,uuid,uuid) to authenticated;
--   grant execute on function public.meeting_set_roster(uuid,uuid[]) to authenticated;
--   drop function public.meeting_save(uuid,integer,text,text,text,text,uuid,public.meeting_classification,public.meeting_mode,text,text,timestamptz,timestamptz,uuid,uuid,uuid,uuid[],jsonb);
--   drop function public.meeting_save_roster(uuid,integer,jsonb);
--   drop table public.meeting_change_history;   -- menghapus riwayat alasan
--   drop function public.meeting_change_history_immutable();
--   drop trigger meeting_participants_bump_version on public.meeting_participants;
--   drop function public.meeting_attendance_bump_version();
--   commit;
-- =====================================================================
