-- =====================================================================
-- YP-MMS — Phase 2 / modul pertama: jalur TULIS rapat (buat, ubah, batalkan, peserta, kehadiran)
-- Prasyarat: 20261116000000_meeting_core_schema.sql (tabel rapat + can_view_meeting + RLS baca).
-- STATUS: DISIAPKAN LOKAL, BELUM DITERAPKAN ke Supabase mana pun. Diuji pada PGlite
--         (tests/db/meetings-mutations.test.ts). Penerapan memerlukan persetujuan eksplisit.
--
-- Tidak mengubah objek migrasi 8; hanya menambah. Keputusan bisnis yang BELUM diputuskan tidak
-- diselesaikan di sini:
--   * Format nomor rapat (PRD 20.2 no.4): meeting_number tetap NULL (tidak dibuat).
--   * Siapa boleh membuat rapat (derived #11): INTERIM = direktur_unit, manager, kepala_divisi
--     dengan cakupan yang meliputi node rapat (sama dengan demo dan kebijakan can_view_meeting).
--   * Izin akses pembuat rapat Rahasia (derived #16): TIDAK dibuat otomatis. Pembuat rapat Rahasia
--     wajib terlibat (pimpinan, notulis, moderator, atau peserta); bila tidak, pembuatan ditolak.
--   * Batas unit peserta (PD-10): tidak dibatasi; syaratnya hanya pengguna aktif.
--   * "Sampai selesai" tanpa jam akhir (derived #18): TIDAK didukung; ends_at tetap wajib.
--   * Peserta tamu (N1), catatan ketidakhadiran (absence_note, perlu desain privasi), lampiran,
--     notifikasi: di luar berkas ini.
--
-- Prinsip: identitas SELALU auth.uid(); tidak ada SECURITY DEFINER tanpa pemeriksaan eksplisit;
-- setiap perubahan dan audit-nya dalam SATU transaksi (gagal audit = gagal aksi); klien tidak
-- diberi hak tulis langsung pada tabel rapat.
-- =====================================================================

begin;

-- 1. Kolom tambahan (tambah saja) ------------------------------------------------------
alter table public.meetings
  add column moderator_id        uuid references public.profiles (id) on delete set null,
  add column row_version         integer not null default 1 check (row_version >= 1),
  add column created_request_id  uuid;

create unique index meetings_request_unique on public.meetings (created_request_id) where created_request_id is not null;
create index meetings_moderator_idx on public.meetings (moderator_id) where moderator_id is not null;

comment on column public.meetings.row_version is 'Naik di setiap UPDATE; dipakai untuk menolak ubah berdasarkan data lama (konkurensi optimistis).';
comment on column public.meetings.created_request_id is 'ID permintaan dari klien agar pembuatan rapat idempoten (klik ganda tidak membuat dua rapat).';

create or replace function public.meetings_bump_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.row_version := old.row_version + 1;
  return new;
end;
$$;

create trigger meetings_bump_version
  before update on public.meetings
  for each row execute function public.meetings_bump_version();

create or replace function public.meetings_moderator_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.moderator_id is not null
     and (tg_op = 'INSERT' or new.moderator_id is distinct from old.moderator_id)
     and not exists (select 1 from public.profiles p where p.id = new.moderator_id and p.is_active) then
    raise exception 'Moderator harus pengguna aktif.';
  end if;

  return new;
end;
$$;

create trigger meetings_moderator_guard
  before insert or update on public.meetings
  for each row execute function public.meetings_moderator_guard();

-- 2. Pemeriksaan hak (bukan hak baca; hak baca tetap can_view_meeting) ----------------------
-- INTERIM (derived #11): peran pengelola rapat menurut demo dan can_view_meeting.
create or replace function public.can_create_meeting_at(p_node uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    public.is_session_valid()
    and public.my_role() in ('direktur_unit', 'manager', 'kepala_divisi')
    and p_node in (select public.my_org_scope())
    and exists (select 1 from public.org_nodes n where n.id = p_node and n.is_active and n.kind <> 'grup'),
    false
  );
$$;

create or replace function public.can_manage_meeting(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select public.can_view_meeting(m.id)
       and public.my_role() in ('direktur_unit', 'manager', 'kepala_divisi')
       and m.org_node_id in (select public.my_org_scope())
      from public.meetings m
     where m.id = p_meeting
  ), false);
$$;

-- 3. Pembantu internal (tidak diberikan ke klien) --------------------------------------------
create or replace function public.meeting_label(p_classification public.meeting_classification, p_title text)
returns text
language sql
immutable
set search_path = ''
as $$
  -- Rapat Rahasia: jangan menaruh judul pada audit log yang dibaca Super Admin (PRD 5.1).
  select case when p_classification = 'rahasia' then 'Rapat Rahasia' else p_title end;
$$;

create or replace function public.meeting_text_ok(p_title text, p_location text, p_url text, p_mode public.meeting_mode)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if char_length(btrim(coalesce(p_title, ''))) not between 3 and 200 then
    raise exception 'Judul rapat harus 3-200 karakter.' using errcode = '22023';
  end if;
  if p_mode <> 'daring' and char_length(btrim(coalesce(p_location, ''))) = 0 then
    raise exception 'Lokasi wajib diisi untuk rapat luring/hibrida.' using errcode = '22023';
  end if;
  if p_mode <> 'luring' and char_length(btrim(coalesce(p_url, ''))) = 0 then
    raise exception 'Tautan rapat wajib diisi untuk rapat daring/hibrida.' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_url, ''))) > 0 and btrim(p_url) !~* '^https?://\S+$' then
    raise exception 'Tautan harus diawali http:// atau https://.' using errcode = '22023';
  end if;
end;
$$;

create or replace function public.meeting_assert_active(p_user uuid, p_label text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_user is not null and not exists (select 1 from public.profiles p where p.id = p_user and p.is_active) then
    raise exception '% harus pengguna aktif.', p_label using errcode = '22023';
  end if;
end;
$$;

-- 4. meeting_create ---------------------------------------------------------------------------
-- p_agendas: [{"topic": "...", "owner_id": "<uuid>|null", "duration_minutes": 30|null}, ...] (urutan = posisi)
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

  return v_id;
end;
$$;

-- 5. meeting_update (data rapat; peserta lewat meeting_set_roster) ---------------------------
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
declare
  v_uid     uuid := (select auth.uid());
  v_m       public.meetings;
  v_type    uuid;
  v_changes jsonb := '[]'::jsonb;
  v_sched   boolean;
  v_class   boolean;
  v_new     integer;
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

  perform public.meeting_assert_active(p_leader, 'Pimpinan rapat');
  perform public.meeting_assert_active(p_notetaker, 'Notulis');
  perform public.meeting_assert_active(p_moderator, 'Moderator');

  v_sched := p_starts is distinct from v_m.starts_at or p_ends is distinct from v_m.ends_at
          or p_mode is distinct from v_m.mode
          or coalesce(nullif(btrim(coalesce(p_location, '')), ''), '') is distinct from coalesce(v_m.location, '')
          or coalesce(nullif(btrim(coalesce(p_url, '')), ''), '') is distinct from coalesce(v_m.meeting_url, '');
  v_class := p_classification is distinct from v_m.classification;

  if (v_sched or v_class) and char_length(btrim(coalesce(p_reason, ''))) < 5 then
    raise exception 'Alasan perubahan wajib diisi (minimal 5 karakter).' using errcode = '22023';
  end if;

  -- Rapat Rahasia: pembuat/pengubah tidak boleh kehilangan akses karena perubahan peran (derived #16 belum diputuskan).
  if p_classification = 'rahasia'
     and not (v_uid = p_leader or v_uid = p_notetaker or v_uid = p_moderator
              or exists (select 1 from public.meeting_participants mp where mp.meeting_id = p_meeting and mp.user_id = v_uid)
              or exists (select 1 from public.meeting_access ma where ma.meeting_id = p_meeting and ma.user_id = v_uid)) then
    raise exception 'Pengubah rapat Rahasia harus tetap terlibat atau memiliki izin akses.' using errcode = '22023';
  end if;

  if btrim(p_title) is distinct from v_m.title then
    v_changes := v_changes || jsonb_build_array(jsonb_build_object('field', 'Judul', 'before', public.meeting_label(v_m.classification, v_m.title), 'after', public.meeting_label(p_classification, btrim(p_title))));
  end if;
  if v_sched then
    v_changes := v_changes || jsonb_build_array(jsonb_build_object('field', 'Jadwal/pelaksanaan', 'before', v_m.starts_at::text || ' - ' || v_m.ends_at::text, 'after', p_starts::text || ' - ' || p_ends::text));
  end if;
  if v_class then
    v_changes := v_changes || jsonb_build_array(jsonb_build_object('field', 'Klasifikasi', 'before', v_m.classification::text, 'after', p_classification::text));
  end if;
  if p_leader is distinct from v_m.leader_id then
    v_changes := v_changes || jsonb_build_array(jsonb_build_object('field', 'Pimpinan', 'before', null, 'after', 'diubah'));
  end if;
  if p_notetaker is distinct from v_m.notetaker_id then
    v_changes := v_changes || jsonb_build_array(jsonb_build_object('field', 'Notulis', 'before', null, 'after', 'diubah'));
  end if;
  if p_moderator is distinct from v_m.moderator_id then
    v_changes := v_changes || jsonb_build_array(jsonb_build_object('field', 'Moderator', 'before', null, 'after', 'diubah'));
  end if;
  if p_org_node is distinct from v_m.org_node_id then
    v_changes := v_changes || jsonb_build_array(jsonb_build_object('field', 'Unit', 'before', null, 'after', 'diubah'));
  end if;

  update public.meetings
     set title = btrim(p_title),
         purpose = nullif(btrim(coalesce(p_purpose, '')), ''),
         meeting_type_id = v_type,
         org_node_id = p_org_node,
         classification = p_classification,
         mode = p_mode,
         location = nullif(btrim(coalesce(p_location, '')), ''),
         meeting_url = nullif(btrim(coalesce(p_url, '')), ''),
         starts_at = p_starts,
         ends_at = p_ends,
         leader_id = p_leader,
         notetaker_id = p_notetaker,
         moderator_id = p_moderator
   where id = p_meeting
   returning row_version into v_new;

  -- Pimpinan, notulis, moderator selalu tetap peserta.
  insert into public.meeting_participants (meeting_id, user_id)
  select p_meeting, u from unnest(array[p_leader, p_notetaker, p_moderator]) as u
   where u is not null
  on conflict (meeting_id, user_id) do nothing;

  perform public.write_audit(
    'Ubah', 'Rapat', public.meeting_label(p_classification, btrim(p_title)),
    case when v_sched or v_class then 'Rapat diubah. Alasan: ' || btrim(p_reason) else 'Rapat diubah.' end,
    v_changes
  );

  return v_new;
end;
$$;

-- 6. meeting_cancel ---------------------------------------------------------------------------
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
    raise exception 'Data rapat sudah berubah oleh pengguna lain. Muat ulang lalu coba lagi.' using errcode = '40001';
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

  return v_new;
end;
$$;

-- 7. meeting_set_roster -----------------------------------------------------------------------
-- Pengelola menetapkan daftar peserta. Pimpinan, notulis, moderator tidak dapat dikeluarkan.
-- Kehadiran peserta yang tetap ada dipertahankan.
create or replace function public.meeting_set_roster(p_meeting uuid, p_participants uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := (select auth.uid());
  v_m       public.meetings;
  v_target  uuid[];
  v_user    uuid;
  v_added   integer;
  v_removed integer;
begin
  if v_uid is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;
  if not public.can_manage_meeting(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select * into v_m from public.meetings where id = p_meeting for update;

  if v_m.status <> 'dijadwalkan' then
    raise exception 'Daftar peserta hanya dapat diubah pada rapat yang masih dijadwalkan.' using errcode = '55000';
  end if;

  select coalesce(array_agg(distinct u), '{}')
    into v_target
    from unnest(coalesce(p_participants, '{}') || v_m.leader_id
                || coalesce(array[v_m.notetaker_id], '{}') || coalesce(array[v_m.moderator_id], '{}')) as u
   where u is not null;

  foreach v_user in array v_target loop
    if not exists (select 1 from public.meeting_participants mp where mp.meeting_id = p_meeting and mp.user_id = v_user) then
      perform public.meeting_assert_active(v_user, 'Peserta');
    end if;
  end loop;

  -- Rapat Rahasia: pengelola tidak boleh mengeluarkan dirinya hingga kehilangan akses tanpa izin eksplisit.
  if v_m.classification = 'rahasia'
     and not (v_uid = any (v_target)
              or exists (select 1 from public.meeting_access ma where ma.meeting_id = p_meeting and ma.user_id = v_uid)) then
    raise exception 'Pengelola rapat Rahasia tidak boleh menghapus dirinya sendiri dari peserta tanpa izin akses.' using errcode = '22023';
  end if;

  delete from public.meeting_participants mp
   where mp.meeting_id = p_meeting and not (mp.user_id = any (v_target));
  get diagnostics v_removed = row_count;

  insert into public.meeting_participants (meeting_id, user_id)
  select p_meeting, u from unnest(v_target) as u
  on conflict (meeting_id, user_id) do nothing;
  get diagnostics v_added = row_count;

  perform public.write_audit(
    'Ubah', 'Peserta Rapat', public.meeting_label(v_m.classification, v_m.title),
    'Daftar peserta diperbarui: ' || v_added || ' ditambahkan, ' || v_removed || ' dihapus.',
    jsonb_build_array(jsonb_build_object('field', 'Jumlah peserta', 'before', null, 'after', array_length(v_target, 1)::text))
  );

  return coalesce(array_length(v_target, 1), 0);
end;
$$;

-- 8. meeting_set_attendance -------------------------------------------------------------------
-- Peserta mengisi kehadirannya sendiri; notulis rapat dan pengelola dapat mengisi siapa pun.
-- Catatan ketidakhadiran sengaja TIDAK ada (perlu desain privasi). Jendela waktu belum diputuskan (N4).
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

  if not (p_user = v_uid or v_m.notetaker_id = v_uid or public.can_manage_meeting(p_meeting)) then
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

-- 9. Hak eksekusi -------------------------------------------------------------------------------
revoke all on function public.meetings_bump_version()                                  from public, anon, authenticated;
revoke all on function public.meetings_moderator_guard()                               from public, anon, authenticated;
revoke all on function public.meeting_label(public.meeting_classification, text)       from public, anon, authenticated;
revoke all on function public.meeting_text_ok(text, text, text, public.meeting_mode)   from public, anon, authenticated;
revoke all on function public.meeting_assert_active(uuid, text)                        from public, anon, authenticated;
revoke all on function public.can_create_meeting_at(uuid)                              from public, anon;
revoke all on function public.can_manage_meeting(uuid)                                 from public, anon;

revoke all on function public.meeting_create(uuid, text, text, text, uuid, public.meeting_classification, public.meeting_mode, text, text, timestamptz, timestamptz, uuid, uuid, uuid, uuid[], jsonb) from public, anon;
revoke all on function public.meeting_update(uuid, integer, text, text, text, text, uuid, public.meeting_classification, public.meeting_mode, text, text, timestamptz, timestamptz, uuid, uuid, uuid) from public, anon;
revoke all on function public.meeting_cancel(uuid, integer, text)                      from public, anon;
revoke all on function public.meeting_set_roster(uuid, uuid[])                         from public, anon;
revoke all on function public.meeting_set_attendance(uuid, uuid, text)                 from public, anon;

grant execute on function public.can_create_meeting_at(uuid)                           to authenticated;
grant execute on function public.can_manage_meeting(uuid)                              to authenticated;
grant execute on function public.meeting_create(uuid, text, text, text, uuid, public.meeting_classification, public.meeting_mode, text, text, timestamptz, timestamptz, uuid, uuid, uuid, uuid[], jsonb) to authenticated;
grant execute on function public.meeting_update(uuid, integer, text, text, text, text, uuid, public.meeting_classification, public.meeting_mode, text, text, timestamptz, timestamptz, uuid, uuid, uuid) to authenticated;
grant execute on function public.meeting_cancel(uuid, integer, text)                   to authenticated;
grant execute on function public.meeting_set_roster(uuid, uuid[])                      to authenticated;
grant execute on function public.meeting_set_attendance(uuid, uuid, text)              to authenticated;

commit;

-- =====================================================================
-- ROLLBACK (manual; menghapus fungsi dan kolom tambahan, BUKAN data rapat lain):
--   begin;
--   drop trigger meetings_bump_version on public.meetings;
--   drop trigger meetings_moderator_guard on public.meetings;
--   drop function public.meeting_set_attendance(uuid, uuid, text), public.meeting_set_roster(uuid, uuid[]),
--                 public.meeting_cancel(uuid, integer, text),
--                 public.meeting_update(uuid, integer, text, text, text, text, uuid, public.meeting_classification, public.meeting_mode, text, text, timestamptz, timestamptz, uuid, uuid, uuid),
--                 public.meeting_create(uuid, text, text, text, uuid, public.meeting_classification, public.meeting_mode, text, text, timestamptz, timestamptz, uuid, uuid, uuid, uuid[], jsonb),
--                 public.meeting_assert_active(uuid, text), public.meeting_text_ok(text, text, text, public.meeting_mode),
--                 public.meeting_label(public.meeting_classification, text),
--                 public.can_manage_meeting(uuid), public.can_create_meeting_at(uuid),
--                 public.meetings_moderator_guard(), public.meetings_bump_version();
--   alter table public.meetings drop column moderator_id, drop column row_version, drop column created_request_id;
--   commit;
-- =====================================================================
