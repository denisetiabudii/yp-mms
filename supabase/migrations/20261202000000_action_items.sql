-- =====================================================================
-- YP-MMS — modul keputusan dan tindak lanjut (FR-008, FR-009, FR-010; notifikasi tugas FR-014)
-- Prasyarat: alur notulen (20261201000000), notifikasi (20261124000000), rapat sampai 20261130000000.
--
-- Acuan perilaku: Mode Demo (createAction, updateActionProgress, verifyAction, reassignAction, cancelAction,
-- addActionNote, canViewAction, canCreateAction, canManageAction).
--   * Keputusan tetap tersimpan di isi notulen (seperti Demo); status keputusan diturunkan dari tindak lanjutnya.
--   * Lima status (PRD 8.2). Perbaikan mengembalikan ke Berjalan. Verifikator tidak boleh PIC.
--   * Terlibat (PIC, pendukung, verifikator, pembuat) selalu melihat tugasnya; selain itu mengikuti rapat asal;
--     tugas tanpa rapat: CEO dan Direktur Unit.
--   * Perilaku Demo yang masih keputusan terbuka dan dipakai di sini: tenggat lampau ditolak (N15), selesai wajib
--     catatan atau bukti (PD-4), waktu selesai = saat diverifikasi (PD-15).
--   * Audit tugas dari rapat Rahasia tanpa judul, nama, atau alasan.
-- =====================================================================

begin;

do $guard$
begin
  if to_regprocedure('public.minute_submit(uuid, integer, jsonb)') is null
     or to_regprocedure('public.can_manage_meeting(uuid)') is null then
    raise exception 'Alur notulen atau fungsi rapat belum ada; terapkan migrasi sebelumnya lebih dahulu.';
  end if;
end
$guard$;

create type public.action_status as enum ('belum_dimulai', 'berjalan', 'menunggu_verifikasi', 'selesai', 'dibatalkan');
create type public.action_priority as enum ('rendah', 'normal', 'tinggi', 'mendesak');

create table public.action_items (
  id              uuid primary key default gen_random_uuid(),
  seq             bigint generated always as identity,
  request_id      uuid unique,
  title           text not null check (char_length(btrim(title)) between 1 and 200),
  meeting_id      uuid references public.meetings (id) on delete restrict,
  decision_id     text check (decision_id is null or decision_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  pic_id          uuid not null references public.profiles (id) on delete restrict,
  deadline_at     timestamptz not null,
  priority        public.action_priority not null default 'normal',
  status          public.action_status not null default 'belum_dimulai',
  progress        integer not null default 0 check (progress between 0 and 100),
  expected_result text not null default '' check (char_length(expected_result) <= 500),
  verifier_id     uuid not null references public.profiles (id) on delete restrict,
  completed_at    timestamptz,
  created_by      uuid not null references public.profiles (id) on delete restrict,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  row_version     integer not null default 1,
  check (verifier_id <> pic_id),
  check (decision_id is null or meeting_id is not null),
  check ((status = 'selesai') = (completed_at is not null))
);

create index action_items_meeting_idx on public.action_items (meeting_id);
create index action_items_pic_idx on public.action_items (pic_id);
create index action_items_verifier_idx on public.action_items (verifier_id);

create table public.action_supporters (
  action_id uuid not null references public.action_items (id) on delete cascade,
  user_id   uuid not null references public.profiles (id) on delete restrict,
  primary key (action_id, user_id)
);

create index action_supporters_user_idx on public.action_supporters (user_id);

create table public.action_updates (
  id        bigint generated always as identity primary key,
  action_id uuid not null references public.action_items (id) on delete cascade,
  at        timestamptz not null default now(),
  actor_id  uuid not null,
  action    text not null check (char_length(action) between 1 and 100),
  status    public.action_status not null,
  progress  integer not null check (progress between 0 and 100),
  note      text check (note is null or char_length(note) <= 4000),
  obstacle  text check (obstacle is null or char_length(obstacle) <= 2000),
  evidence  text check (evidence is null or char_length(evidence) <= 1000)
);

create index action_updates_action_idx on public.action_updates (action_id, id);

create function public.action_updates_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Riwayat tindak lanjut tidak dapat diubah.';
end;
$$;

create trigger action_updates_no_change
  before update on public.action_updates
  for each row execute function public.action_updates_immutable();

-- Catatan tanpa penugasan (PRD 10): bukan tindak lanjut, tidak masuk metrik.
create table public.action_notes (
  id          uuid primary key default gen_random_uuid(),
  meeting_id  uuid not null references public.meetings (id) on delete cascade,
  decision_id text check (decision_id is null or decision_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  text        text not null check (char_length(text) between 3 and 500),
  created_by  uuid not null references public.profiles (id) on delete restrict,
  created_at  timestamptz not null default now()
);

create index action_notes_meeting_idx on public.action_notes (meeting_id);

/* ---------------------------------------------------------------- Aturan akses ---------------------------------------------------------------- */

create function public.can_view_action(p_action uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_session_valid() and exists (
    select 1 from public.action_items a
     where a.id = p_action
       and (a.pic_id = (select auth.uid()) or a.verifier_id = (select auth.uid()) or a.created_by = (select auth.uid())
            or exists (select 1 from public.action_supporters s where s.action_id = a.id and s.user_id = (select auth.uid()))
            or (a.meeting_id is not null and public.can_view_meeting(a.meeting_id))
            or (a.meeting_id is null and coalesce(public.my_role() in ('ceo', 'direktur_unit'), false)))
  );
$$;

-- p_meeting NULL = instruksi langsung (CEO atau Direktur Unit).
create function public.can_create_action(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    public.is_session_valid() and case
      when p_meeting is null then public.my_role() in ('ceo', 'direktur_unit')
      else public.can_view_meeting(p_meeting) and exists (
        select 1 from public.meetings m
         where m.id = p_meeting
           and (m.leader_id = (select auth.uid()) or m.notetaker_id = (select auth.uid()) or public.can_manage_meeting(m.id)))
    end, false);
$$;

create function public.can_manage_action(p_action uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.is_session_valid() and exists (
    select 1 from public.action_items a
     where a.id = p_action
       and (a.verifier_id = (select auth.uid())
            or case when a.meeting_id is not null then public.can_manage_meeting(a.meeting_id)
                    else public.my_role() in ('ceo', 'direktur_unit') end)
  ), false);
$$;

alter table public.action_items enable row level security;
alter table public.action_supporters enable row level security;
alter table public.action_updates enable row level security;
alter table public.action_notes enable row level security;

create policy "action_items_select" on public.action_items
  for select to authenticated using (public.can_view_action(id));
create policy "action_supporters_select" on public.action_supporters
  for select to authenticated using (public.can_view_action(action_id));
create policy "action_updates_select" on public.action_updates
  for select to authenticated using (public.can_view_action(action_id));
create policy "action_notes_select" on public.action_notes
  for select to authenticated using (public.can_view_meeting(meeting_id));

revoke all on public.action_items, public.action_supporters, public.action_updates, public.action_notes from anon, authenticated;
grant select on public.action_items, public.action_supporters, public.action_updates, public.action_notes to authenticated;
revoke insert, update, delete, truncate on public.action_items, public.action_supporters, public.action_updates, public.action_notes from service_role;

/* ---------------------------------------------------------------- Notifikasi tugas ---------------------------------------------------------------- */

alter table public.notifications
  alter column meeting_id drop not null,
  add column action_id uuid references public.action_items (id) on delete cascade,
  drop constraint notifications_kind_check,
  drop constraint notifications_entity_type_check,
  add constraint notifications_kind_check check (kind in ('undangan', 'pengingat', 'dibatalkan', 'notulen-review', 'notulen-revisi', 'notulen-disetujui', 'tugas-baru', 'verifikasi', 'tugas-selesai')),
  add constraint notifications_entity_type_check check (entity_type in ('meeting', 'minute', 'action')),
  add constraint notifications_target_check check (case when entity_type = 'action' then action_id is not null and meeting_id is null else meeting_id is not null and action_id is null end);

drop policy "notifications_select_own" on public.notifications;
create policy "notifications_select_own" on public.notifications
  for select to authenticated using (
    recipient_id = (select auth.uid())
    and case when action_id is not null then public.can_view_action(action_id) else public.can_view_meeting(meeting_id) end);

create function public.notify_action(p_action uuid, p_recipients uuid[], p_kind text, p_message text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (recipient_id, kind, entity_type, action_id, message)
  select distinct u, p_kind, 'action', p_action, left(p_message, 2000)
    from unnest(coalesce(p_recipients, '{}')) as u
    join public.profiles p on p.id = u and p.is_active
   where u is distinct from (select auth.uid());
$$;

-- p_keys: id notifikasi tersimpan, atau kunci pengingat turunan "<jenis>:<id>" (rapat, notulen, tugas).
create or replace function public.notifications_set_read(p_keys text[], p_read boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_key   text;
  v_kind  text;
  v_id    uuid;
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
         and case when n.action_id is not null then public.can_view_action(n.action_id) else public.can_view_meeting(n.meeting_id) end;
      get diagnostics v_n = row_count;
    elsif v_key ~ '^(pengingat|notulen-review|notulen-revisi|deadline|terlambat|verifikasi):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      v_kind := split_part(v_key, ':', 1);
      v_id := split_part(v_key, ':', 2)::uuid;

      if p_read then
        if (v_kind in ('pengingat', 'notulen-review', 'notulen-revisi') and public.can_view_meeting(v_id))
           or (v_kind in ('deadline', 'terlambat', 'verifikasi') and public.can_view_action(v_id)) then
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

/* ---------------------------------------------------------------- Pembantu internal ---------------------------------------------------------------- */

create function public.action_number(p_seq bigint)
returns text
language sql
immutable
set search_path = ''
as $$ select 'AI-' || case when p_seq < 1000 then lpad(p_seq::text, 3, '0') else p_seq::text end; $$;

create function public.action_wib(p_at timestamptz)
returns text
language sql
stable
set search_path = ''
as $$ select to_char(p_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI'); $$;

create function public.action_status_label(p_status public.action_status)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_status when 'belum_dimulai' then 'Belum dimulai' when 'berjalan' then 'Berjalan'
                       when 'menunggu_verifikasi' then 'Menunggu verifikasi' when 'selesai' then 'Selesai' else 'Dibatalkan' end;
$$;

create function public.action_is_confidential(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select coalesce((select m.classification = 'rahasia' from public.meetings m where m.id = p_meeting), false); $$;

-- Satu peristiwa audit per aksi. Untuk rapat Rahasia: label netral, ringkasan netral, tanpa nama atau alasan.
create function public.action_audit(p_row public.action_items, p_verb text, p_summary text, p_neutral text, p_changes jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secret boolean := public.action_is_confidential(p_row.meeting_id);
begin
  perform public.write_audit(
    p_verb, 'Action item',
    case when v_secret then 'Rapat Rahasia' else p_row.title end,
    public.action_number(p_row.seq) || ' ' || case when v_secret then p_neutral else p_summary end,
    (case when v_secret then '[]'::jsonb else coalesce(p_changes, '[]'::jsonb) end)
      || jsonb_build_array(jsonb_build_object('field', 'ID tindak lanjut', 'before', null, 'after', p_row.id::text)));
end;
$$;

create function public.action_name(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$ select coalesce((select p.full_name from public.profiles p where p.id = p_user), '?'); $$;

-- Kunci baris, pastikan terlihat, dan periksa versi yang dilihat pemanggil.
create function public.action_lock(p_action uuid)
returns public.action_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.action_items;
begin
  if (select auth.uid()) is null or not public.can_view_action(p_action) then
    raise exception 'Tindak lanjut tidak ditemukan.' using errcode = 'P0002';
  end if;

  select * into v_row from public.action_items where id = p_action for update;

  if not public.can_view_action(p_action) then
    raise exception 'Tindak lanjut tidak ditemukan.' using errcode = 'P0002';
  end if;

  return v_row;
end;
$$;

create function public.action_check_decision(p_meeting uuid, p_decision text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_decision is null then
    return;
  end if;
  if p_meeting is null or not exists (
       select 1 from public.meeting_minutes mm, jsonb_array_elements(coalesce(mm.content -> 'decisions', '[]'::jsonb)) d
        where mm.meeting_id = p_meeting and d ->> 'id' = p_decision) then
    raise exception 'Keputusan asal tidak ditemukan pada notulen rapat ini.' using errcode = '22023';
  end if;
end;
$$;

-- Keputusan yang memerlukan tindak lanjut dan belum punya satu pun yang tidak dibatalkan.
create or replace function public.minute_awaiting_follow_up(p_meeting uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
    from public.meeting_minutes mm, jsonb_array_elements(coalesce(mm.content -> 'decisions', '[]'::jsonb)) d
   where mm.meeting_id = p_meeting and coalesce((d ->> 'needsAction')::boolean, false)
     and not exists (select 1 from public.action_items a
                      where a.meeting_id = p_meeting and a.decision_id = d ->> 'id' and a.status <> 'dibatalkan');
$$;

/* ---------------------------------------------------------------- Perintah ---------------------------------------------------------------- */

create function public.action_create(
  p_request_id uuid, p_title text, p_meeting uuid, p_decision text, p_pic uuid, p_supporters uuid[],
  p_deadline timestamptz, p_priority public.action_priority, p_expected text, p_verifier uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid        uuid := (select auth.uid());
  v_title      text := btrim(coalesce(p_title, ''));
  v_supporters uuid[];
  v_row        public.action_items;
  v_existing   record;
begin
  if p_meeting is not null then
    if v_uid is null or not public.can_view_meeting(p_meeting) then
      raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
    end if;

    -- Mengunci rapat: pergantian pimpinan, notulis, atau pengelola tidak berlomba dengan pembuatan.
    perform 1 from public.meetings where id = p_meeting for update;
  end if;

  if v_uid is null or not public.can_create_action(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  if p_request_id is not null then
    select a.id, a.created_by into v_existing from public.action_items a where a.request_id = p_request_id;

    if found then
      if v_existing.created_by <> v_uid then
        raise exception 'Tidak berwenang.' using errcode = '42501';
      end if;

      return v_existing.id;
    end if;
  end if;

  select coalesce(array_agg(distinct u), '{}') into v_supporters from unnest(coalesce(p_supporters, '{}')) as u where u is not null;

  if v_title = '' then
    raise exception 'Judul tindak lanjut wajib diisi.' using errcode = '22023';
  end if;
  if char_length(v_title) > 200 then
    raise exception 'Judul maksimal 200 karakter.' using errcode = '22023';
  end if;
  if p_pic is null then
    raise exception 'PIC wajib dipilih.' using errcode = '22023';
  end if;
  if p_deadline is null then
    raise exception 'Tanggal dan jam batas waktu wajib diisi.' using errcode = '22023';
  end if;
  if p_deadline < now() then
    raise exception 'Batas waktu tidak boleh sebelum waktu sekarang.' using errcode = '22023';
  end if;
  if p_verifier is null then
    raise exception 'Verifikator wajib dipilih.' using errcode = '22023';
  end if;
  if p_verifier = p_pic then
    raise exception 'Verifikator tidak boleh sama dengan PIC.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_supporters || array[p_pic, p_verifier]) as u
              where not exists (select 1 from public.profiles p where p.id = u and p.is_active)) then
    raise exception 'PIC, pendukung, dan verifikator harus pengguna aktif.' using errcode = '22023';
  end if;
  if p_pic = any (v_supporters) then
    raise exception 'PIC tidak perlu dipilih sebagai pendukung.' using errcode = '22023';
  end if;
  if coalesce(array_length(v_supporters, 1), 0) > 50 then
    raise exception 'Pendukung terlalu banyak.' using errcode = '22023';
  end if;
  if char_length(coalesce(p_expected, '')) > 500 then
    raise exception 'Hasil yang diharapkan maksimal 500 karakter.' using errcode = '22023';
  end if;

  perform public.action_check_decision(p_meeting, p_decision);

  insert into public.action_items (request_id, title, meeting_id, decision_id, pic_id, deadline_at, priority, expected_result, verifier_id, created_by)
  values (p_request_id, v_title, p_meeting, p_decision, p_pic, p_deadline, coalesce(p_priority, 'normal'), btrim(coalesce(p_expected, '')), p_verifier, v_uid)
  returning * into v_row;

  insert into public.action_supporters (action_id, user_id) select v_row.id, u from unnest(v_supporters) as u;
  insert into public.action_updates (action_id, actor_id, action, status, progress) values (v_row.id, v_uid, 'Tindak lanjut dibuat', 'belum_dimulai', 0);

  perform public.action_audit(v_row, 'Buat',
    'dibuat untuk ' || public.action_name(p_pic) || ', batas waktu ' || public.action_wib(p_deadline) || '.', 'dibuat.',
    jsonb_build_array(
      jsonb_build_object('field', 'PIC', 'before', null, 'after', public.action_name(p_pic)),
      jsonb_build_object('field', 'Verifikator', 'before', null, 'after', public.action_name(p_verifier))));

  perform public.notify_action(v_row.id, array[p_pic] || v_supporters, 'tugas-baru',
    'Tugas baru ' || public.action_number(v_row.seq) || ': ' || v_title || ' (batas waktu ' || public.action_wib(p_deadline) || ').');

  return v_row.id;
end;
$$;

-- p_status: 'berjalan' (progres) atau 'menunggu_verifikasi' (ajukan selesai).
create function public.action_progress(p_action uuid, p_expected_version integer, p_status public.action_status, p_progress integer, p_note text, p_obstacle text, p_evidence text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := (select auth.uid());
  v_old      public.action_items := public.action_lock(p_action);
  v_note     text := btrim(coalesce(p_note, ''));
  v_obstacle text := btrim(coalesce(p_obstacle, ''));
  v_evidence text := btrim(coalesce(p_evidence, ''));
  v_done     boolean := p_status = 'menunggu_verifikasi';
  v_progress integer;
  v_row      public.action_items;
begin
  if not (v_old.pic_id = v_uid or public.can_manage_action(p_action)) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if v_old.status not in ('belum_dimulai', 'berjalan') then
    raise exception 'Tindak lanjut ini tidak dapat diperbarui pada status saat ini.' using errcode = '55000';
  end if;
  if p_expected_version is distinct from v_old.row_version then
    raise exception 'Tindak lanjut sudah berubah. Muat ulang lalu coba lagi.' using errcode = 'YP001';
  end if;
  if p_status is null or p_status not in ('berjalan', 'menunggu_verifikasi') then
    raise exception 'Status tidak dikenal.' using errcode = '22023';
  end if;
  if p_progress is null or p_progress not between 0 and 100 then
    raise exception 'Progres harus berupa angka 0–100.' using errcode = '22023';
  end if;
  if v_done and v_note = '' and v_evidence = '' then
    raise exception 'Isi catatan atau bukti penyelesaian sebelum diajukan.' using errcode = '22023';
  end if;
  if not v_done and v_note = '' then
    raise exception 'Catatan progres wajib diisi.' using errcode = '22023';
  end if;
  if v_evidence <> '' and v_evidence !~* '^https?://\S+$' and char_length(v_evidence) < 5 then
    raise exception 'Isi tautan (https://…) atau uraian bukti yang jelas.' using errcode = '22023';
  end if;
  if char_length(v_note) > 2000 or char_length(v_obstacle) > 2000 or char_length(v_evidence) > 1000 then
    raise exception 'Isian terlalu panjang.' using errcode = '22023';
  end if;

  v_progress := case when v_done then 100 else p_progress end;

  update public.action_items set status = p_status, progress = v_progress, updated_at = now(), row_version = row_version + 1
   where id = p_action returning * into v_row;

  insert into public.action_updates (action_id, actor_id, action, status, progress, note, obstacle, evidence)
  values (p_action, v_uid, case when v_done then 'Diajukan untuk verifikasi' else 'Progres diperbarui' end, p_status, v_progress,
          nullif(v_note, ''), nullif(v_obstacle, ''), nullif(v_evidence, ''));

  perform public.action_audit(v_row, case when v_done then 'Ajukan' else 'Ubah' end,
    case when v_done then 'diajukan untuk verifikasi.' else 'progres menjadi ' || v_progress || '%.' end,
    case when v_done then 'diajukan untuk verifikasi.' else 'progres diperbarui.' end,
    jsonb_build_array(
      jsonb_build_object('field', 'Status', 'before', public.action_status_label(v_old.status), 'after', public.action_status_label(p_status)),
      jsonb_build_object('field', 'Progres', 'before', null, 'after', v_progress || '%')));

  if v_done then
    perform public.notify_action(p_action, array[v_row.verifier_id], 'verifikasi',
      public.action_number(v_row.seq) || ' menunggu verifikasi Anda: ' || v_row.title);
  end if;

  return v_row.row_version;
end;
$$;

-- p_decision: 'ok' (selesai) atau 'rework' (kembali Berjalan, komentar wajib). Hanya verifikator, bukan PIC.
create function public.action_verify(p_action uuid, p_expected_version integer, p_decision text, p_note text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_old  public.action_items := public.action_lock(p_action);
  v_note text := btrim(coalesce(p_note, ''));
  v_ok   boolean := p_decision = 'ok';
  v_row  public.action_items;
begin
  if v_old.verifier_id is distinct from v_uid or v_old.pic_id = v_uid or v_old.status <> 'menunggu_verifikasi' then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if p_expected_version is distinct from v_old.row_version then
    raise exception 'Tindak lanjut sudah berubah. Muat ulang lalu coba lagi.' using errcode = 'YP001';
  end if;
  if p_decision is null or p_decision not in ('ok', 'rework') then
    raise exception 'Keputusan verifikasi tidak dikenal.' using errcode = '22023';
  end if;
  if not v_ok and v_note = '' then
    raise exception 'Komentar wajib diisi saat meminta perbaikan.' using errcode = '22023';
  end if;
  if char_length(v_note) > 2000 then
    raise exception 'Komentar maksimal 2000 karakter.' using errcode = '22023';
  end if;

  update public.action_items
     set status = case when v_ok then 'selesai'::public.action_status else 'berjalan'::public.action_status end,
         progress = case when v_ok then 100 else least(progress, 90) end,
         completed_at = case when v_ok then now() end,
         updated_at = now(), row_version = row_version + 1
   where id = p_action returning * into v_row;

  insert into public.action_updates (action_id, actor_id, action, status, progress, note)
  values (p_action, v_uid, case when v_ok then 'Diverifikasi selesai' else 'Perbaikan diminta' end, v_row.status, v_row.progress, nullif(v_note, ''));

  perform public.action_audit(v_row, 'Verifikasi',
    case when v_ok then 'diverifikasi selesai.' else 'dikembalikan untuk diperbaiki. ' || v_note end,
    case when v_ok then 'diverifikasi selesai.' else 'dikembalikan untuk diperbaiki.' end,
    jsonb_build_array(jsonb_build_object('field', 'Status', 'before', 'Menunggu verifikasi', 'after', public.action_status_label(v_row.status))));

  if v_ok then
    perform public.notify_action(p_action,
      array[v_row.pic_id] || array(select s.user_id from public.action_supporters s where s.action_id = p_action),
      'tugas-selesai', public.action_number(v_row.seq) || ' telah diverifikasi selesai: ' || v_row.title);
  else
    perform public.notify_action(p_action, array[v_row.pic_id], 'tugas-baru',
      public.action_number(v_row.seq) || ' dikembalikan untuk diperbaiki: ' || v_note);
  end if;

  return v_row.row_version;
end;
$$;

-- p_deadline / p_pic NULL = tidak berubah.
create function public.action_reassign(p_action uuid, p_expected_version integer, p_deadline timestamptz, p_pic uuid, p_reason text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := (select auth.uid());
  v_old      public.action_items := public.action_lock(p_action);
  v_reason   text := btrim(coalesce(p_reason, ''));
  v_deadline boolean;
  v_picked   boolean;
  v_parts    text[] := '{}';
  v_row      public.action_items;
begin
  if not public.can_manage_action(p_action) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if v_old.status not in ('belum_dimulai', 'berjalan', 'menunggu_verifikasi') then
    raise exception 'Tindak lanjut ini sudah ditutup.' using errcode = '55000';
  end if;
  if p_expected_version is distinct from v_old.row_version then
    raise exception 'Tindak lanjut sudah berubah. Muat ulang lalu coba lagi.' using errcode = 'YP001';
  end if;

  v_deadline := p_deadline is not null and p_deadline <> v_old.deadline_at;
  v_picked := p_pic is not null and p_pic <> v_old.pic_id;

  if not v_deadline and not v_picked then
    raise exception 'Pilih batas waktu atau PIC baru yang berbeda dari saat ini.' using errcode = '22023';
  end if;
  if v_reason = '' then
    raise exception 'Alasan perubahan wajib diisi.' using errcode = '22023';
  end if;
  if char_length(v_reason) > 2000 then
    raise exception 'Alasan maksimal 2000 karakter.' using errcode = '22023';
  end if;
  if v_deadline and p_deadline < now() then
    raise exception 'Batas waktu tidak boleh sebelum waktu sekarang.' using errcode = '22023';
  end if;
  if v_picked and (p_pic = v_old.verifier_id or not exists (select 1 from public.profiles p where p.id = p_pic and p.is_active)) then
    raise exception 'PIC baru harus pengguna aktif dan bukan verifikator.' using errcode = '22023';
  end if;

  if v_deadline then
    v_parts := v_parts || ('Batas Waktu ' || public.action_wib(v_old.deadline_at) || ' → ' || public.action_wib(p_deadline));
  end if;
  if v_picked then
    v_parts := v_parts || ('PIC ' || public.action_name(v_old.pic_id) || ' → ' || public.action_name(p_pic));
    delete from public.action_supporters s where s.action_id = p_action and s.user_id = p_pic;
  end if;

  update public.action_items
     set deadline_at = case when v_deadline then p_deadline else deadline_at end,
         pic_id = case when v_picked then p_pic else pic_id end,
         updated_at = now(), row_version = row_version + 1
   where id = p_action returning * into v_row;

  insert into public.action_updates (action_id, actor_id, action, status, progress, note)
  values (p_action, v_uid, 'Penugasan diubah', v_row.status, v_row.progress, array_to_string(v_parts, '; ') || '. Alasan: ' || v_reason);

  perform public.action_audit(v_row, 'Ubah', 'penugasan diubah. Alasan: ' || v_reason, 'penugasan diubah.',
    (select jsonb_agg(jsonb_build_object('field', 'Penugasan', 'before', null, 'after', part)) from unnest(v_parts) as part));

  perform public.notify_action(p_action, array[v_row.pic_id] || case when v_picked then array[v_old.pic_id] else '{}'::uuid[] end,
    'tugas-baru', 'Penugasan ' || public.action_number(v_row.seq) || ' berubah: ' || array_to_string(v_parts, '; ') || '.');

  return v_row.row_version;
end;
$$;

create function public.action_cancel(p_action uuid, p_expected_version integer, p_reason text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_old    public.action_items := public.action_lock(p_action);
  v_reason text := btrim(coalesce(p_reason, ''));
  v_row    public.action_items;
begin
  if not public.can_manage_action(p_action) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if v_old.status not in ('belum_dimulai', 'berjalan', 'menunggu_verifikasi') then
    raise exception 'Tindak lanjut ini sudah ditutup.' using errcode = '55000';
  end if;
  if p_expected_version is distinct from v_old.row_version then
    raise exception 'Tindak lanjut sudah berubah. Muat ulang lalu coba lagi.' using errcode = 'YP001';
  end if;
  if v_reason = '' or char_length(v_reason) > 2000 then
    raise exception 'Alasan pembatalan wajib diisi.' using errcode = '22023';
  end if;

  update public.action_items set status = 'dibatalkan', updated_at = now(), row_version = row_version + 1
   where id = p_action returning * into v_row;

  insert into public.action_updates (action_id, actor_id, action, status, progress, note)
  values (p_action, v_uid, 'Dibatalkan', 'dibatalkan', v_row.progress, v_reason);

  perform public.action_audit(v_row, 'Ubah', 'dibatalkan. Alasan: ' || v_reason, 'dibatalkan.',
    jsonb_build_array(jsonb_build_object('field', 'Status', 'before', public.action_status_label(v_old.status), 'after', 'Dibatalkan')));

  perform public.notify_action(p_action,
    array[v_row.pic_id] || array(select s.user_id from public.action_supporters s where s.action_id = p_action),
    'tugas-baru', public.action_number(v_row.seq) || ' dibatalkan: ' || v_reason);

  return v_row.row_version;
end;
$$;

create function public.action_add_note(p_meeting uuid, p_decision text, p_text text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_m    public.meetings;
  v_text text := btrim(coalesce(p_text, ''));
  v_id   uuid;
begin
  if v_uid is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;

  select * into v_m from public.meetings where id = p_meeting for update;

  if not public.can_create_action(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if char_length(v_text) < 3 then
    raise exception 'Catatan minimal 3 karakter.' using errcode = '22023';
  end if;
  if char_length(v_text) > 500 then
    raise exception 'Catatan maksimal 500 karakter.' using errcode = '22023';
  end if;

  perform public.action_check_decision(p_meeting, p_decision);

  insert into public.action_notes (meeting_id, decision_id, text, created_by) values (p_meeting, p_decision, v_text, v_uid) returning id into v_id;

  perform public.write_audit('Buat', 'Catatan tindak lanjut', public.meeting_label(v_m.classification, v_m.title), 'Catatan tanpa penugasan dicatat.',
    case when v_m.classification = 'rahasia' then '[]'::jsonb else jsonb_build_array(jsonb_build_object('field', 'Catatan', 'before', null, 'after', v_text)) end
      || jsonb_build_array(jsonb_build_object('field', 'ID rapat', 'before', null, 'after', p_meeting::text)));

  return v_id;
end;
$$;

-- Daftar orang untuk formulir tugas dan penanggung jawab keputusan: hanya bagi yang berwenang membuat atau mengelola.
create function public.action_people()
returns table (id uuid, full_name text, position_label text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (public.is_session_valid() and (
       public.can_create_action(null)
       or exists (select 1 from public.meetings m where m.deleted_at is null and public.can_create_action(m.id))
       or exists (select 1 from public.action_items a where public.can_manage_action(a.id)))) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  return query
    select p.id, p.full_name, public.person_position_label(p.id)
      from public.profiles p
     where p.is_active
     order by p.full_name, p.id;
end;
$$;

-- Nama orang yang tercatat pada tugas atau catatan yang boleh dilihat pemanggil; id lain tidak dikembalikan.
create function public.action_visible_people()
returns table (id uuid, full_name text, position_label text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_session_valid() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  return query
    with visible as (select a.* from public.action_items a where public.can_view_action(a.id)),
    ids as (
      select v.pic_id as uid from visible v
      union select v.verifier_id from visible v
      union select s.user_id from public.action_supporters s join visible v on v.id = s.action_id
      union select u.actor_id from public.action_updates u join visible v on v.id = u.action_id
      union select n.created_by from public.action_notes n where public.can_view_meeting(n.meeting_id)
    )
    select p.id, p.full_name, public.person_position_label(p.id)
      from public.profiles p join ids on ids.uid = p.id
     order by p.full_name, p.id;
end;
$$;

/* ---------------------------------------------------------------- Hak eksekusi ---------------------------------------------------------------- */

revoke all on function public.action_updates_immutable() from public, anon, authenticated;
revoke all on function public.notify_action(uuid, uuid[], text, text) from public, anon, authenticated;
revoke all on function public.action_number(bigint) from public, anon, authenticated;
revoke all on function public.action_wib(timestamptz) from public, anon, authenticated;
revoke all on function public.action_status_label(public.action_status) from public, anon, authenticated;
revoke all on function public.action_is_confidential(uuid) from public, anon, authenticated;
revoke all on function public.action_audit(public.action_items, text, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.action_name(uuid) from public, anon, authenticated;
revoke all on function public.action_lock(uuid) from public, anon, authenticated;
revoke all on function public.action_check_decision(uuid, text) from public, anon, authenticated;
revoke all on function public.minute_awaiting_follow_up(uuid) from public, anon, authenticated;

revoke all on function public.can_view_action(uuid), public.can_create_action(uuid), public.can_manage_action(uuid) from public, anon;
grant execute on function public.can_view_action(uuid), public.can_create_action(uuid), public.can_manage_action(uuid) to authenticated;

revoke all on function public.action_create(uuid, text, uuid, text, uuid, uuid[], timestamptz, public.action_priority, text, uuid) from public, anon;
revoke all on function public.action_progress(uuid, integer, public.action_status, integer, text, text, text) from public, anon;
revoke all on function public.action_verify(uuid, integer, text, text) from public, anon;
revoke all on function public.action_reassign(uuid, integer, timestamptz, uuid, text) from public, anon;
revoke all on function public.action_cancel(uuid, integer, text) from public, anon;
revoke all on function public.action_add_note(uuid, text, text) from public, anon;
revoke all on function public.action_people() from public, anon;
revoke all on function public.action_visible_people() from public, anon;
grant execute on function public.action_create(uuid, text, uuid, text, uuid, uuid[], timestamptz, public.action_priority, text, uuid) to authenticated;
grant execute on function public.action_progress(uuid, integer, public.action_status, integer, text, text, text) to authenticated;
grant execute on function public.action_verify(uuid, integer, text, text) to authenticated;
grant execute on function public.action_reassign(uuid, integer, timestamptz, uuid, text) to authenticated;
grant execute on function public.action_cancel(uuid, integer, text) to authenticated;
grant execute on function public.action_add_note(uuid, text, text) to authenticated;
grant execute on function public.action_people() to authenticated;
grant execute on function public.action_visible_people() to authenticated;

commit;

-- =====================================================================
-- ROLLBACK MANUAL (hanya bila diminta; menghapus semua tindak lanjut, catatan, dan notifikasi tugas):
--   delete from public.notifications where entity_type = 'action';
--   pulihkan kebijakan notifications_select_own, constraint, dan notifications_set_read dari 20261124000000;
--   pulihkan minute_awaiting_follow_up dari 20261201000000;
--   alter table public.notifications drop column action_id, alter column meeting_id set not null;
--   drop table public.action_notes, public.action_updates, public.action_supporters, public.action_items cascade;
--   drop function semua public.action_* , public.can_view_action, public.can_create_action, public.can_manage_action,
--     public.notify_action; drop type public.action_status, public.action_priority;
-- =====================================================================
