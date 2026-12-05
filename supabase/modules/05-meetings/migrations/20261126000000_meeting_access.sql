-- =====================================================================
-- YP-MMS — modul rapat: izin akses eksplisit, akses pembuat rapat Rahasia, audit pembatalan tanpa teks bebas
-- Prasyarat: 20261124000000 (notify_meeting).
--
-- Acuan perilaku: Mode Demo (grantMeetingAccess, revokeMeetingAccess, createMeeting).
--   * Pengelola yang boleh melihat rapat memberi atau mencabut izin akses; penerima diberi tahu. Audit lewat trigger yang
--     sudah ada (label netral untuk Rahasia).
--   * Pengelola dapat membaca daftar izin rapat yang dikelolanya (sebelumnya hanya pimpinan dan penerima).
--   * Pembuat rapat Rahasia yang tidak terlibat mendapat izin akses (sebelumnya pembuatan ditolak).
--   * Perbedaan yang disengaja dari Demo: audit pembatalan TIDAK memuat alasan (sebelumnya alasan, termasuk untuk rapat
--     Rahasia, tersalin ke audit log yang dibaca Super Admin). Alasan tetap tersimpan pada rapat dan notifikasi peserta.
-- =====================================================================

begin;

do $guard$
begin
  if to_regprocedure('public.notify_meeting(uuid, uuid[], text, text)') is null then
    raise exception 'notify_meeting belum ada; terapkan 20261124000000 lebih dahulu.';
  end if;
end
$guard$;

create policy "meeting_access_select_manager" on public.meeting_access
  for select to authenticated using ((select public.can_manage_meeting(meeting_id)));
-- Baris izin milik sendiri hanya terbaca dengan sesi yang sah (akun nonaktif tidak lagi melihatnya).
alter policy "meeting_access_select" on public.meeting_access
  using ((user_id = (select auth.uid()) and (select public.is_session_valid())) or public.is_meeting_leader(meeting_id));

create function public.meeting_grant_access(p_meeting uuid, p_user uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_m    public.meetings;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_uid is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;
  if not public.can_manage_meeting(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select * into v_m from public.meetings where id = p_meeting for update;

  if p_user is null or not exists (select 1 from public.profiles p where p.id = p_user and p.is_active) then
    raise exception 'Pengguna harus aktif.' using errcode = '22023';
  end if;
  if char_length(coalesce(v_note, '')) > 300 then
    raise exception 'Catatan maksimal 300 karakter.' using errcode = '22023';
  end if;
  if exists (select 1 from public.meeting_access a where a.meeting_id = p_meeting and a.user_id = p_user) then
    raise exception 'Pengguna ini sudah memiliki izin akses.' using errcode = '22023';
  end if;

  insert into public.meeting_access (meeting_id, user_id, granted_by, note) values (p_meeting, p_user, v_uid, v_note);

  perform public.notify_meeting(p_meeting, array[p_user], 'undangan', 'Anda diberi akses ke rapat "' || v_m.title || '".');
end;
$$;

create function public.meeting_revoke_access(p_meeting uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;
  if not public.can_manage_meeting(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  perform 1 from public.meetings where id = p_meeting for update;

  delete from public.meeting_access a where a.meeting_id = p_meeting and a.user_id = p_user;

  if not found then
    raise exception 'Izin akses tidak ditemukan.' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.meeting_grant_access(uuid, uuid, text) from public, anon;
revoke all on function public.meeting_revoke_access(uuid, uuid) from public, anon;
grant execute on function public.meeting_grant_access(uuid, uuid, text) to authenticated;
grant execute on function public.meeting_revoke_access(uuid, uuid) to authenticated;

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

  -- Sama dengan Demo: pembuat rapat Rahasia yang tidak terlibat mendapat izin akses eksplisit (tercatat di audit).
  if p_classification = 'rahasia' and not (v_uid = any (v_people)) then
    insert into public.meeting_access (meeting_id, user_id, granted_by, note) values (v_id, v_uid, v_uid, 'Pembuat rapat');
  end if;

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
    'Rapat dibatalkan.', -- alasan tersimpan di rapat, tidak di audit
    jsonb_build_array(jsonb_build_object('field', 'Status', 'before', v_m.status::text, 'after', 'dibatalkan'))
  );

  perform public.notify_meeting(p_meeting, (select array_agg(mp.user_id) from public.meeting_participants mp where mp.meeting_id = p_meeting),
    'dibatalkan', 'Rapat "' || v_m.title || '" dibatalkan. Alasan: ' || btrim(p_reason));

  return v_new;
end;
$$;

commit;

-- =====================================================================
-- ROLLBACK MANUAL (hanya bila diminta): jalankan ulang meeting_create dan meeting_cancel dari 20261124000000, lalu
--   drop function public.meeting_grant_access(uuid, uuid, text), public.meeting_revoke_access(uuid, uuid);
--   drop policy "meeting_access_select_manager" on public.meeting_access;
-- =====================================================================
