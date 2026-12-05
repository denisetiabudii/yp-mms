-- =====================================================================
-- YP-MMS — penanggung jawab rapat: wewenang atas akses terpisah dari izin akses
-- Prasyarat: 20261126000000 (meeting_access), 20261128000000 (session_revocation).
--
-- Masalah: wewenang mengelola = "dapat melihat + role pengelola + cakupan". Izin akses memenuhi "dapat melihat", sehingga
-- pengelola yang hanya diberi izin dapat memberi dan mencabut akses orang lain.
--
-- Rancangan (sama dengan Mode Demo):
--   * meeting_managers: penanggung jawab. Berlaku hanya bila LAYAK (aktif, direktur_unit/manager/kepala_divisi, node rapat
--     dalam cakupan). Pembuat menjadi penanggung jawab pertama. Super Admin dan CEO tidak pernah layak.
--   * Memberi/mencabut akses dan mengatur penanggung jawab: HANYA penanggung jawab.
--   * Tanggung jawab memberi akses melihat. Izin akses hanya memberi akses melihat.
--   * Rapat Rahasia: hanya penanggung jawab yang mengelola. Umum/Internal: pengelola dalam cakupan tetap mengelola.
--   * Data lama: pembuat bila layak; rapat Rahasia tanpa pembuat layak: pimpinan bila layak; selain itu dibiarkan dan
--     dilaporkan. Tidak ada pengguna lain yang dipilih.
-- Invarian "Rahasia selalu punya penanggung jawab" ditegakkan migrasi 20261130000000.
--
-- Juga: meeting_cancel dan meeting_set_notetaker memeriksa wewenang lagi setelah baris rapat terkunci (fungsi tulis lain
-- sudah begitu); meeting_update dan meeting_set_roster dipensiunkan, karena mengubah klasifikasi/peserta tanpa aturan
-- penanggung jawab dan sebelumnya hanya tertutup oleh hak akses.
--
-- Perbaikan celah lama: meeting_set_attendance mengizinkan siapa pun yang dapat melihat rapat TANPA notulis mengisi
-- kehadiran orang lain (perbandingan dengan NULL). Kini sama dengan Mode Demo.
-- =====================================================================

begin;

do $guard$
begin
  if to_regprocedure('public.meeting_grant_access(uuid, uuid, text)') is null or to_regprocedure('public.session_revoke_others()') is null then
    raise exception 'Terapkan 20261126000000 dan 20261128000000 lebih dahulu.';
  end if;
end
$guard$;

create table public.meeting_managers (
  meeting_id  uuid not null references public.meetings (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  assigned_by uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  primary key (meeting_id, user_id)
);
create index meeting_managers_user_idx on public.meeting_managers (user_id);

alter table public.meeting_managers enable row level security;
revoke all on public.meeting_managers from public, anon, authenticated;
grant select on public.meeting_managers to authenticated; -- tulis hanya lewat fungsi

-- Cakupan organisasi seorang pengguna (bukan hanya pemanggil).
create function public.user_org_scope(p_user uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  with recursive scope as (
    select a.org_node_id as id from public.user_assignments a where a.user_id = p_user
    union
    select n.id from public.org_nodes n join scope s on n.parent_id = s.id
  )
  select id from scope;
$$;

create function public.is_eligible_manager(p_user uuid, p_node uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
           select 1 from public.profiles p
            where p.id = p_user and p.is_active and p.role in ('direktur_unit', 'manager', 'kepala_divisi')
         )
     and p_node in (select public.user_org_scope(p_user));
$$;

create function public.has_eligible_manager(p_meeting uuid, p_node uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.meeting_managers mm
     where mm.meeting_id = p_meeting and public.is_eligible_manager(mm.user_id, p_node)
  );
$$;

revoke all on function public.user_org_scope(uuid) from public, anon, authenticated;
revoke all on function public.is_eligible_manager(uuid, uuid) from public, anon, authenticated;
revoke all on function public.has_eligible_manager(uuid, uuid) from public, anon, authenticated;

-- Pemanggil adalah penanggung jawab yang masih layak, dengan sesi yang sah.
create function public.can_manage_access(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_session_valid()
     and exists (
       select 1
         from public.meetings m
         join public.meeting_managers mm on mm.meeting_id = m.id and mm.user_id = (select auth.uid())
        where m.id = p_meeting and m.deleted_at is null and public.is_eligible_manager(mm.user_id, m.org_node_id)
     );
$$;

revoke all on function public.can_manage_access(uuid) from public, anon;
grant execute on function public.can_manage_access(uuid) to authenticated;

create or replace function public.can_view_meeting(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select
      m.deleted_at is null
      and public.is_session_valid()
      and (
        m.leader_id = (select auth.uid())
        or m.notetaker_id = (select auth.uid())
        or exists (select 1 from public.meeting_participants mp
                    where mp.meeting_id = m.id and mp.user_id = (select auth.uid()))
        or exists (select 1 from public.meeting_access ma
                    where ma.meeting_id = m.id and ma.user_id = (select auth.uid()))
        or public.can_manage_access(m.id)
        or (m.classification = 'umum'
            and public.org_node_unit(m.org_node_id) in (select public.my_unit_ids()))
        or (m.classification = 'internal'
            and public.my_role() in ('ceo', 'direktur_unit', 'manager', 'kepala_divisi')
            and m.org_node_id in (select public.my_org_scope()))
      )
    from public.meetings m
    where m.id = p_meeting
  ), false);
$$;

create or replace function public.can_manage_meeting(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select public.can_manage_access(m.id)
        or (m.deleted_at is null
            and m.classification <> 'rahasia'
            and public.is_session_valid()
            and public.my_role() in ('direktur_unit', 'manager', 'kepala_divisi')
            and m.org_node_id in (select public.my_org_scope()))
      from public.meetings m
     where m.id = p_meeting
  ), false);
$$;

alter policy "meeting_access_select_manager" on public.meeting_access
  using ((select public.can_manage_access(meeting_id)));

create policy "meeting_managers_select" on public.meeting_managers
  for select to authenticated
  using ((select public.can_manage_access(meeting_id))
         or public.is_meeting_leader(meeting_id)
         or (user_id = (select auth.uid()) and (select public.is_session_valid())));

-- ---- Data lama (sebelum pemicu audit dipasang) ----
insert into public.meeting_managers (meeting_id, user_id, assigned_by)
select m.id, m.created_by, m.created_by
  from public.meetings m
 where m.deleted_at is null and public.is_eligible_manager(m.created_by, m.org_node_id);

insert into public.meeting_managers (meeting_id, user_id)
select m.id, m.leader_id
  from public.meetings m
 where m.deleted_at is null and m.classification = 'rahasia'
   and not exists (select 1 from public.meeting_managers mm where mm.meeting_id = m.id)
   and public.is_eligible_manager(m.leader_id, m.org_node_id);

do $report$
declare r record;
begin
  for r in select m.id from public.meetings m
            where m.deleted_at is null and m.classification = 'rahasia'
              and not exists (select 1 from public.meeting_managers mm where mm.meeting_id = m.id)
  loop
    raise notice 'Rapat Rahasia % belum memiliki penanggung jawab yang sah; tidak diisi.', r.id;
  end loop;
end
$report$;

create function public.meeting_managers_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r        public.meeting_managers := case when tg_op = 'DELETE' then old else new end;
  v_class  public.meeting_classification;
  v_title  text;
  v_label  text;
  v_user   text := coalesce((select p.full_name from public.profiles p where p.id = r.user_id), 'Pengguna');
begin
  select m.classification, m.title into v_class, v_title from public.meetings m where m.id = r.meeting_id;
  v_label := case when found then public.meeting_label(v_class, v_title) else 'Rapat' end;

  perform public.write_audit(
    case when tg_op = 'DELETE' then 'Cabut penanggung jawab' else 'Tetapkan penanggung jawab' end,
    'Rapat',
    v_label,
    case when tg_op = 'DELETE'
         then 'Tanggung jawab ' || v_user || ' atas rapat dicabut.'
         else v_user || ' ditetapkan sebagai penanggung jawab rapat.' end,
    jsonb_build_array(jsonb_build_object('field', 'Penanggung jawab',
      'before', case when tg_op = 'DELETE' then v_user end,
      'after', case when tg_op = 'DELETE' then null else v_user end))
  );

  return null;
end;
$$;

revoke all on function public.meeting_managers_audit() from public, anon, authenticated;

create trigger meeting_managers_audit
  after insert or delete on public.meeting_managers
  for each row execute function public.meeting_managers_audit();

-- ---- Izin akses: wewenang penanggung jawab ----
create or replace function public.meeting_grant_access(p_meeting uuid, p_user uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m   public.meetings;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_uid is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;
  if not public.can_manage_access(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select * into v_m from public.meetings where id = p_meeting for update;

  if not public.can_manage_access(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  if p_user is null or not exists (select 1 from public.profiles p where p.id = p_user and p.is_active) then
    raise exception 'Pengguna harus aktif.' using errcode = '22023';
  end if;
  if exists (select 1 from public.meeting_managers mm where mm.meeting_id = p_meeting and mm.user_id = p_user
              and public.is_eligible_manager(mm.user_id, v_m.org_node_id)) then
    raise exception 'Penanggung jawab rapat sudah memiliki akses.' using errcode = '22023';
  end if;
  if exists (select 1 from public.meeting_access a where a.meeting_id = p_meeting and a.user_id = p_user) then
    raise exception 'Pengguna ini sudah memiliki izin akses.' using errcode = '22023';
  end if;
  if char_length(coalesce(v_note, '')) > 300 then
    raise exception 'Catatan maksimal 300 karakter.' using errcode = '22023';
  end if;

  insert into public.meeting_access (meeting_id, user_id, granted_by, note) values (p_meeting, p_user, v_uid, v_note);

  perform public.notify_meeting(p_meeting, array[p_user], 'undangan', 'Anda diberi akses ke rapat "' || v_m.title || '".');
end;
$$;

create or replace function public.meeting_revoke_access(p_meeting uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m   public.meetings;
begin
  if v_uid is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;
  if not public.can_manage_access(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select * into v_m from public.meetings where id = p_meeting for update;

  if not public.can_manage_access(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  delete from public.meeting_access a where a.meeting_id = p_meeting and a.user_id = p_user;

  if not found then
    raise exception 'Izin akses tidak ditemukan.' using errcode = 'P0002';
  end if;
end;
$$;

-- ---- Penanggung jawab ----
create function public.meeting_add_manager(p_meeting uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m   public.meetings;
begin
  if v_uid is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;
  if not public.can_manage_access(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select * into v_m from public.meetings where id = p_meeting for update;

  if not public.can_manage_access(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  if p_user is null or not public.is_eligible_manager(p_user, v_m.org_node_id) then
    raise exception 'Penanggung jawab harus pengelola aktif yang cakupannya meliputi rapat.' using errcode = '22023';
  end if;
  if exists (select 1 from public.meeting_managers mm where mm.meeting_id = p_meeting and mm.user_id = p_user) then
    raise exception 'Pengguna ini sudah menjadi penanggung jawab.' using errcode = '22023';
  end if;

  insert into public.meeting_managers (meeting_id, user_id, assigned_by) values (p_meeting, p_user, v_uid);

  perform public.notify_meeting(p_meeting, array[p_user], 'undangan', 'Anda ditetapkan sebagai penanggung jawab rapat "' || v_m.title || '".');
end;
$$;

create function public.meeting_remove_manager(p_meeting uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m   public.meetings;
begin
  if v_uid is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;
  if not public.can_manage_access(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select * into v_m from public.meetings where id = p_meeting for update;

  if not public.can_manage_access(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  delete from public.meeting_managers mm where mm.meeting_id = p_meeting and mm.user_id = p_user;

  if not found then
    raise exception 'Penanggung jawab tidak ditemukan.' using errcode = 'P0002';
  end if;
  if not public.has_eligible_manager(p_meeting, v_m.org_node_id) then
    raise exception 'Rapat Rahasia harus selalu memiliki penanggung jawab aktif. Alihkan tanggung jawab lebih dahulu.' using errcode = 'YP002';
  end if;
end;
$$;

-- Pengalihan: pengganti ditetapkan dan pemegang lama dicabut dalam satu transaksi.
create function public.meeting_transfer_manager(p_meeting uuid, p_from uuid, p_to uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m   public.meetings;
begin
  if v_uid is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;
  if not public.can_manage_access(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select * into v_m from public.meetings where id = p_meeting for update;

  if not public.can_manage_access(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  if p_to is null or not public.is_eligible_manager(p_to, v_m.org_node_id) then
    raise exception 'Penanggung jawab harus pengelola aktif yang cakupannya meliputi rapat.' using errcode = '22023';
  end if;
  if exists (select 1 from public.meeting_managers mm where mm.meeting_id = p_meeting and mm.user_id = p_to) then
    raise exception 'Pengguna ini sudah menjadi penanggung jawab.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.meeting_managers mm where mm.meeting_id = p_meeting and mm.user_id = p_from) then
    raise exception 'Penanggung jawab tidak ditemukan.' using errcode = 'P0002';
  end if;

  insert into public.meeting_managers (meeting_id, user_id, assigned_by) values (p_meeting, p_to, v_uid);
  delete from public.meeting_managers mm where mm.meeting_id = p_meeting and mm.user_id = p_from;

  perform public.notify_meeting(p_meeting, array[p_to], 'undangan', 'Anda ditetapkan sebagai penanggung jawab rapat "' || v_m.title || '".');
end;
$$;

revoke all on function public.meeting_add_manager(uuid, uuid) from public, anon;
revoke all on function public.meeting_remove_manager(uuid, uuid) from public, anon;
revoke all on function public.meeting_transfer_manager(uuid, uuid, uuid) from public, anon;
grant execute on function public.meeting_add_manager(uuid, uuid) to authenticated;
grant execute on function public.meeting_remove_manager(uuid, uuid) to authenticated;
grant execute on function public.meeting_transfer_manager(uuid, uuid, uuid) to authenticated;

-- ---- Pembuatan dan perubahan rapat ----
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

  -- Pembuat adalah penanggung jawab pertama; tanggung jawab itu juga memberinya akses melihat.
  insert into public.meeting_managers (meeting_id, user_id, assigned_by) values (v_id, v_uid, v_uid);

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

  -- Wewenang diperiksa ulang setelah baris terkunci (tanggung jawab dapat berubah selagi menunggu).
  if not public.can_manage_meeting(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  if v_m.status <> 'dijadwalkan' then
    raise exception 'Hanya rapat yang masih dijadwalkan yang dapat diubah.' using errcode = '55000';
  end if;
  if p_expected_version is distinct from v_m.row_version then
    raise exception 'Data rapat sudah berubah oleh pengguna lain. Muat ulang lalu coba lagi.' using errcode = 'YP001';
  end if;
  if p_org_node is distinct from v_m.org_node_id and not public.can_create_meeting_at(p_org_node) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  -- Menjadikan atau melepas status Rahasia hanya oleh penanggung jawab.
  if p_classification is distinct from v_m.classification
     and (p_classification = 'rahasia' or v_m.classification = 'rahasia')
     and not public.can_manage_access(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  -- Pindah unit tidak boleh menghilangkan semua penanggung jawab.
  if p_org_node is distinct from v_m.org_node_id
     and public.has_eligible_manager(p_meeting, v_m.org_node_id)
     and not public.has_eligible_manager(p_meeting, p_org_node) then
    raise exception 'Rapat Rahasia harus selalu memiliki penanggung jawab aktif. Alihkan tanggung jawab lebih dahulu.' using errcode = 'YP002';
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

-- ---- Batalkan dan tetapkan notulis: periksa ulang setelah terkunci ----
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

  -- Wewenang diperiksa LAGI setelah baris terkunci: tanggung jawab dapat dicabut selagi permintaan ini menunggu.
  if not public.can_manage_meeting(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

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
    'Rapat dibatalkan.', -- alasan tersimpan di rapat, tidak di audit
    jsonb_build_array(jsonb_build_object('field', 'Status', 'before', v_m.status::text, 'after', 'dibatalkan'))
  );

  perform public.notify_meeting(p_meeting, (select array_agg(mp.user_id) from public.meeting_participants mp where mp.meeting_id = p_meeting),
    'dibatalkan', 'Rapat "' || v_m.title || '" dibatalkan. Alasan: ' || btrim(p_reason));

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

-- ---- Kehadiran: tidak diketahui berarti ditolak ----
create or replace function public.meeting_set_attendance(p_meeting uuid, p_user uuid, p_status text)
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
  if not coalesce(p_user = v_uid or v_m.notetaker_id = v_uid or public.can_manage_meeting(p_meeting), false) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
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

  -- Status yang sah divalidasi trigger meeting_participants_guard (app_settings.attendance_statuses).
  update public.meeting_participants
     set attendance_status = p_status, responded_at = now()
   where meeting_id = p_meeting and user_id = p_user;

  perform public.write_audit(
    'Ubah', 'Kehadiran Rapat', public.meeting_label(v_m.classification, v_m.title),
    'Kehadiran diperbarui.',
    jsonb_build_array(jsonb_build_object('field', 'Status kehadiran', 'before', v_old, 'after', p_status))
  );
end;
$$;

-- ---- Fungsi lama dipensiunkan: tidak ada pemanggil, termasuk service_role ----
create or replace function public.meeting_update(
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
  p_moderator        uuid
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'Fungsi ini sudah dipensiunkan; gunakan meeting_save atau meeting_save_roster.' using errcode = '0A000';
end;
$$;

create or replace function public.meeting_set_roster(p_meeting uuid, p_participants uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'Fungsi ini sudah dipensiunkan; gunakan meeting_save atau meeting_save_roster.' using errcode = '0A000';
end;
$$;

revoke all on function public.meeting_update(uuid, integer, text, text, text, text, uuid, public.meeting_classification, public.meeting_mode, text, text, timestamptz, timestamptz, uuid, uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.meeting_set_roster(uuid, uuid[]) from public, anon, authenticated, service_role;

-- Tidak ada jalur tulis langsung ke data yang menentukan wewenang, kepemilikan, klasifikasi, atau keterlihatan rapat:
-- aplikasi menulisnya hanya lewat fungsi. Kunci server (service_role) dipakai aplikasi hanya untuk Auth dan percobaan
-- masuk, jadi hak tulisnya di sini dicabut. Pemilik database tetap dapat (di luar jangkauan aturan ini).
revoke insert, update, delete, truncate on public.meetings, public.meeting_participants, public.meeting_access, public.meeting_managers
  from service_role;

commit;

-- =====================================================================
-- ROLLBACK MANUAL (hanya bila diminta), dalam urutan ini:
--   1. Jalankan ulang definisi sebelumnya: can_view_meeting (20261116000000); can_manage_meeting, meeting_update,
--      meeting_set_roster, meeting_set_attendance (20261117000000); meeting_save, meeting_set_notetaker (20261124000000);
--      meeting_create, meeting_grant_access, meeting_revoke_access, meeting_cancel (20261126000000).
--      PERHATIAN: meeting_set_attendance lama mengembalikan celah kehadiran; meeting_update dan meeting_set_roster tetap
--      tanpa hak execute bagi authenticated.
--   2. alter policy "meeting_access_select_manager" on public.meeting_access using ((select public.can_manage_meeting(meeting_id)));
--   3. grant insert, update, delete, truncate on public.meetings, public.meeting_participants, public.meeting_access to service_role;
--   4. drop function public.meeting_add_manager(uuid,uuid), public.meeting_remove_manager(uuid,uuid), public.meeting_transfer_manager(uuid,uuid,uuid);
--   5. drop table public.meeting_managers cascade;
--   6. drop function public.meeting_managers_audit(), public.can_manage_access(uuid), public.has_eligible_manager(uuid,uuid), public.is_eligible_manager(uuid,uuid), public.user_org_scope(uuid);
-- Bila 20261130000000 sudah diterapkan, jalankan rollback-nya lebih dahulu.
-- =====================================================================
