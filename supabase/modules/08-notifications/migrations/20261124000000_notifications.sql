-- =====================================================================
-- YP-MMS — modul notifikasi: notifikasi dalam aplikasi (FR-014)
-- Prasyarat: modul rapat (20261117000000 sampai 20261123000000).
--
-- Acuan perilaku: Mode Demo (notify, setNotificationsRead, selectNotifications).
--   * Notifikasi ditulis fungsi rapat dalam TRANSAKSI YANG SAMA dengan perubahannya; pelaku tidak diberi tahu.
--     Undangan (buat, peserta baru, notulis ditetapkan), jadwal/tempat berubah, pembatalan beserta alasannya.
--   * Hanya penerima yang dapat membacanya, dan hanya selama ia masih boleh melihat rapatnya.
--   * Status baca per pengguna; membaca bukan peristiwa bisnis sehingga tidak masuk audit.
--   * Terpisah dari insiden keamanan dan audit log. Tidak ada email, WhatsApp, atau push.
-- Lima fungsi rapat diganti HANYA untuk menyisipkan pemanggilan notify_meeting; aturan lainnya sama.
-- =====================================================================

begin;

do $guard$
begin
  if to_regprocedure('public.meeting_set_notetaker(uuid, integer, uuid)') is null
     or to_regprocedure('public.meeting_save_roster(uuid, integer, jsonb)') is null then
    raise exception 'Fungsi rapat belum lengkap; terapkan migrasi rapat sampai 20261123000000 lebih dahulu.';
  end if;
end
$guard$;

create table public.notifications (
  id           uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  kind         text not null check (kind in ('undangan', 'pengingat', 'dibatalkan', 'notulen-review', 'notulen-revisi', 'notulen-disetujui')),
  entity_type  text not null default 'meeting' check (entity_type in ('meeting', 'minute')),
  meeting_id   uuid not null references public.meetings (id) on delete cascade,
  message      text not null check (char_length(message) between 1 and 2000),
  created_at   timestamptz not null default now(),
  read_at      timestamptz
);

create index notifications_recipient_idx on public.notifications (recipient_id, created_at desc);

-- Status baca untuk pengingat turunan (tidak disimpan sebagai baris notifikasi), kunci "jenis:id-rapat".
create table public.notification_reads (
  user_id uuid not null references public.profiles (id) on delete cascade,
  key     text not null check (char_length(key) between 3 and 100),
  at      timestamptz not null default now(),
  primary key (user_id, key)
);

alter table public.notifications enable row level security;
alter table public.notification_reads enable row level security;

create policy "notifications_select_own" on public.notifications
  for select to authenticated using (recipient_id = (select auth.uid()) and (select public.can_view_meeting(meeting_id)));
create policy "notification_reads_select_own" on public.notification_reads
  for select to authenticated using (user_id = (select auth.uid()) and (select public.is_session_valid()));

revoke all on public.notifications, public.notification_reads from anon, authenticated;
grant select on public.notifications, public.notification_reads to authenticated;

-- Pembantu internal: hanya dipanggil fungsi bisnis. Penerima unik, aktif, dan bukan pelaku.
create function public.notify_meeting(p_meeting uuid, p_recipients uuid[], p_kind text, p_message text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (recipient_id, kind, meeting_id, message)
  select distinct u, p_kind, p_meeting, left(p_message, 2000)
    from unnest(coalesce(p_recipients, '{}')) as u
    join public.profiles p on p.id = u and p.is_active
   where u is distinct from (select auth.uid());
$$;

revoke all on function public.notify_meeting(uuid, uuid[], text, text) from public, anon, authenticated;

-- p_keys: id notifikasi tersimpan, atau "pengingat:<id rapat>" untuk pengingat turunan. Hanya milik sendiri.
create function public.notifications_set_read(p_keys text[], p_read boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_key   text;
  v_n     integer;
  v_total integer := 0;
begin
  if v_uid is null or not public.is_session_valid() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if p_read is null or p_keys is null or coalesce(array_length(p_keys, 1), 0) > 500 then
    raise exception 'Data tidak valid.' using errcode = '22023';
  end if;

  foreach v_key in array p_keys loop
    v_n := 0;

    if v_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      update public.notifications n
         set read_at = case when p_read then now() end
       where n.id = v_key::uuid and n.recipient_id = v_uid and (n.read_at is null) = p_read
         and public.can_view_meeting(n.meeting_id);
      get diagnostics v_n = row_count;
    elsif v_key ~ '^pengingat:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      if p_read then
        if public.can_view_meeting(substr(v_key, 11)::uuid) then
          insert into public.notification_reads (user_id, key) values (v_uid, v_key) on conflict (user_id, key) do nothing;
          get diagnostics v_n = row_count;
        end if;
      else
        delete from public.notification_reads r where r.user_id = v_uid and r.key = v_key;
        get diagnostics v_n = row_count;
      end if;
    end if;

    v_total := v_total + v_n;
  end loop;

  return v_total;
end;
$$;

revoke all on function public.notifications_set_read(text[], boolean) from public, anon;
grant execute on function public.notifications_set_read(text[], boolean) to authenticated;

create or replace function public.meeting_create(
  p_request_id     uuid,
  p_title          text,
  p_purpose        text,
  p_type_code      text,
  p_org_node       uuid,
  p_classification public.meeting_classification,
  p_mode           public.meeting_mode,
  p_location       text,
  p_url            text,
  p_starts         timestamptz,
  p_ends           timestamptz,
  p_leader         uuid,
  p_notetaker      uuid,
  p_moderator      uuid,
  p_participants   uuid[],
  p_agendas        jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := (select auth.uid());
  v_type     uuid;
  v_id       uuid;
  v_existing record;
  v_people   uuid[];
  v_user     uuid;
  v_item     jsonb;
  v_pos      integer := 0;
  v_topic    text;
begin
  if v_uid is null or not public.can_create_meeting_at(p_org_node) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  -- Idempoten: permintaan yang sama dari pembuat yang sama mengembalikan rapat yang sudah dibuat.
  if p_request_id is not null then
    select m.id, m.created_by into v_existing from public.meetings m where m.created_request_id = p_request_id;

    if found then
      if v_existing.created_by <> v_uid then
        raise exception 'Tidak berwenang.' using errcode = '42501';
      end if;

      return v_existing.id;
    end if;
  end if;

  select t.id into v_type from public.meeting_types t where t.code = p_type_code and t.is_active;

  if v_type is null then
    raise exception 'Jenis rapat tidak dikenal.' using errcode = '22023';
  end if;

  perform public.meeting_text_ok(p_title, p_location, p_url, p_mode);

  if p_starts is null or p_ends is null or p_ends <= p_starts then
    raise exception 'Waktu selesai harus setelah waktu mulai.' using errcode = '22023';
  end if;
  if p_purpose is not null and char_length(p_purpose) > 2000 then
    raise exception 'Tujuan rapat maksimal 2000 karakter.' using errcode = '22023';
  end if;
  if p_leader is null then
    raise exception 'Pimpinan rapat wajib dipilih.' using errcode = '22023';
  end if;
  if p_agendas is null or jsonb_typeof(p_agendas) <> 'array' or jsonb_array_length(p_agendas) < 1 then
    raise exception 'Minimal satu agenda harus diisi.' using errcode = '22023';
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

  -- Rapat Rahasia: pembuat wajib terlibat, karena izin akses otomatis belum diputuskan (derived #16).
  if p_classification = 'rahasia' and not (v_uid = any (v_people)) then
    raise exception 'Pembuat rapat Rahasia harus terlibat sebagai pimpinan, notulis, moderator, atau peserta.' using errcode = '22023';
  end if;

  insert into public.meetings
    (title, purpose, meeting_type_id, org_node_id, classification, mode, location, meeting_url,
     starts_at, ends_at, leader_id, notetaker_id, moderator_id, created_by, created_request_id)
  values
    (btrim(p_title), nullif(btrim(coalesce(p_purpose, '')), ''), v_type, p_org_node, p_classification, p_mode,
     nullif(btrim(coalesce(p_location, '')), ''), nullif(btrim(coalesce(p_url, '')), ''),
     p_starts, p_ends, p_leader, p_notetaker, p_moderator, v_uid, p_request_id)
  -- Dua permintaan paralel dengan request_id sama: yang kalah tidak error, ia mengembalikan rapat pemenang.
  on conflict (created_request_id) where created_request_id is not null do nothing
  returning id into v_id;

  if v_id is null then
    select m.id into v_id from public.meetings m where m.created_request_id = p_request_id and m.created_by = v_uid;

    if v_id is null then
      raise exception 'Tidak berwenang.' using errcode = '42501';
    end if;

    return v_id;
  end if;

  insert into public.meeting_participants (meeting_id, user_id)
  select v_id, u from unnest(v_people) as u;

  for v_item in select * from jsonb_array_elements(p_agendas) loop
    v_topic := btrim(coalesce(v_item ->> 'topic', ''));

    if char_length(v_topic) not between 2 and 200 then
      raise exception 'Topik agenda harus 2-200 karakter.' using errcode = '22023';
    end if;

    v_pos := v_pos + 1;

    insert into public.meeting_agendas (meeting_id, position, topic, owner_id, duration_minutes)
    values (v_id, v_pos, v_topic, nullif(v_item ->> 'owner_id', '')::uuid, nullif(v_item ->> 'duration_minutes', '')::integer);
  end loop;

  perform public.write_audit(
    'Buat', 'Rapat', public.meeting_label(p_classification, btrim(p_title)), 'Rapat dijadwalkan.',
    jsonb_build_array(
      jsonb_build_object('field', 'Klasifikasi', 'before', null, 'after', p_classification::text),
      jsonb_build_object('field', 'Waktu', 'before', null, 'after', p_starts::text || ' - ' || p_ends::text)
    )
  );

  perform public.notify_meeting(v_id, v_people, 'undangan', 'Anda diundang ke rapat "' || btrim(p_title) || '" pada ' || to_char(p_starts at time zone 'Asia/Jakarta', 'YYYY-MM-DD') || '.');

  return v_id;
end;
$$;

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
  v_new_people uuid[];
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
    raise exception 'Data rapat sudah berubah oleh pengguna lain. Muat ulang lalu coba lagi.' using errcode = 'YP001';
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

  select coalesce(array_agg(u), '{}') into v_new_people from unnest(v_people) as u
   where not exists (select 1 from public.meeting_participants mp where mp.meeting_id = p_meeting and mp.user_id = u);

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

  -- Sama dengan Demo: jadwal/pelaksanaan/tempat berubah -> semua peserta; selain itu hanya yang baru diundang.
  if v_sched then
    perform public.notify_meeting(p_meeting, v_people, 'pengingat', 'Jadwal rapat "' || btrim(p_title) || '" berubah menjadi ' || to_char(p_starts at time zone 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI') || '.');
  else
    perform public.notify_meeting(p_meeting, v_new_people, 'undangan', 'Anda diundang ke rapat "' || btrim(p_title) || '" pada ' || to_char(p_starts at time zone 'Asia/Jakarta', 'YYYY-MM-DD') || '.');
  end if;

  return v_new;
end;
$$;

create or replace function public.meeting_cancel(p_meeting uuid, p_expected_version integer, p_reason text)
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
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then
    raise exception 'Alasan pembatalan wajib diisi (minimal 5 karakter).' using errcode = '22023';
  end if;

  select * into v_m from public.meetings where id = p_meeting for update;

  if v_m.status <> 'dijadwalkan' then
    raise exception 'Hanya rapat yang masih dijadwalkan yang dapat dibatalkan.' using errcode = '55000';
  end if;
  if p_expected_version is distinct from v_m.row_version then
    raise exception 'Data rapat sudah berubah oleh pengguna lain. Muat ulang lalu coba lagi.' using errcode = 'YP001';
  end if;

  update public.meetings
     set status = 'dibatalkan', cancelled_at = now(), cancel_reason = btrim(p_reason)
   where id = p_meeting
   returning row_version into v_new;

  perform public.write_audit(
    'Batalkan', 'Rapat', public.meeting_label(v_m.classification, v_m.title),
    'Rapat dibatalkan. Alasan: ' || btrim(p_reason),
    jsonb_build_array(jsonb_build_object('field', 'Status', 'before', v_m.status::text, 'after', 'dibatalkan'))
  );

  perform public.notify_meeting(p_meeting, (select array_agg(mp.user_id) from public.meeting_participants mp where mp.meeting_id = p_meeting),
    'dibatalkan', 'Rapat "' || v_m.title || '" dibatalkan. Alasan: ' || btrim(p_reason));

  return v_new;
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

  perform public.notify_meeting(p_meeting, (select array_agg(u) from unnest(v_ids) as u where not (u = any (v_current))),
    'undangan', 'Anda diundang ke rapat "' || v_m.title || '".');

  return v_new;
end;
$$;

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

  perform public.notify_meeting(p_meeting, array[p_notetaker], 'undangan', 'Anda ditetapkan sebagai notulis rapat "' || v_m.title || '".');

  return v_new;
end;
$$;

commit;

-- =====================================================================
-- ROLLBACK MANUAL (hanya bila diminta): jalankan ulang kelima fungsi rapat dari migrasi sebelumnya, lalu
--   drop function public.notifications_set_read(text[], boolean), public.notify_meeting(uuid, uuid[], text, text);
--   drop table public.notification_reads, public.notifications;   -- menghapus notifikasi tersimpan
-- =====================================================================
