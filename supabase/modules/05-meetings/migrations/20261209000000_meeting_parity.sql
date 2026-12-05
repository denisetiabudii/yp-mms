-- =====================================================================
-- YP-MMS — kesetaraan rapat dengan Mode Demo
-- Prasyarat: penanggung jawab (20261129000000), nomor rapat (20261203000000), audit (20261208000000).
--
--   * Rapat "Sampai Selesai": jam selesai boleh kosong. meeting_create dan meeting_save diganti hanya untuk itu
--     (serta alasan perubahan dicatat di audit); aturan lain sama.
--   * Rapat lama yang belum bernomor diberi nomor sesuai urutan pembuatannya (PRD 10 r1).
--   * Pengelola dapat mengelompokkan peserta menurut organisasi: daftar node penugasan, tanpa data lain.
-- =====================================================================

begin;

alter table public.meetings alter column ends_at drop not null;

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

  -- p_ends kosong = "Sampai Selesai".
  if p_starts is null or (p_ends is not null and p_ends <= p_starts) then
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
      jsonb_build_object('field', 'Waktu', 'before', null, 'after', p_starts::text || ' - ' || coalesce(p_ends::text, 'sampai selesai'))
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

  -- p_ends kosong = "Sampai Selesai".
  if p_starts is null or (p_ends is not null and p_ends <= p_starts) then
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

  -- Alasan perubahan ikut tercatat di audit (PRD 15.3), kecuali untuk rapat Rahasia.
  if v_label <> 'Rapat Rahasia' then
    perform set_config('yp.audit_reason', left(btrim(coalesce(p_reason, '')), 500), true);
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

-- Nomor untuk rapat lama: format sama dengan pemicu, urut menurut waktu pembuatan. Nomor yang ada tidak diubah.
do $backfill$
declare
  r      record;
  v_unit text;
  v_dept text;
  v_at   timestamp;
  v_seq  integer;
begin
  for r in select m.id, m.org_node_id, m.starts_at from public.meetings m where m.meeting_number is null order by m.created_at, m.id loop
    v_at := r.starts_at at time zone 'Asia/Jakarta';
    select coalesce(n.code, 'GRP') into v_unit from public.org_nodes n where n.id = public.org_node_unit(r.org_node_id);
    v_unit := coalesce(v_unit, 'GRP');
    with recursive up as (
      select n.id, n.parent_id, n.kind, n.code, 0 as depth from public.org_nodes n where n.id = r.org_node_id
      union all
      select p.id, p.parent_id, p.kind, p.code, up.depth + 1 from public.org_nodes p join up on p.id = up.parent_id where up.depth < 20
    )
    select u.code into v_dept from up u where u.kind = 'departemen' order by u.depth limit 1;

    insert into public.meeting_number_counters as c (unit_code, year, last)
    values (v_unit, extract(year from v_at)::integer, 1)
    on conflict (unit_code, year) do update set last = c.last + 1
    returning c.last into v_seq;

    update public.meetings
       set meeting_number = 'YP/' || v_unit || '/' || coalesce(v_dept, 'UMUM') || '/'
         || case when v_seq < 1000 then lpad(v_seq::text, 3, '0') else v_seq::text end || '/'
         || (array['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'])[extract(month from v_at)::integer] || '/'
         || extract(year from v_at)::integer
     where id = r.id;
  end loop;
end
$backfill$;

create function public.assignable_people_nodes()
returns table (user_id uuid, org_node_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (public.is_session_valid() and public.my_role() in ('direktur_unit', 'manager', 'kepala_divisi')) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  return query
    select ua.user_id, ua.org_node_id
      from public.user_assignments ua join public.profiles p on p.id = ua.user_id
     where p.is_active and p.role <> 'super_admin';
end;
$$;

revoke all on function public.assignable_people_nodes() from public, anon;
grant execute on function public.assignable_people_nodes() to authenticated;

commit;

-- =====================================================================
-- ROLLBACK MANUAL: jalankan ulang meeting_create dan meeting_save dari 20261129000000;
--   drop function public.assignable_people_nodes(). Kolom ends_at dapat dibuat wajib lagi hanya bila tidak ada rapat
--   tanpa jam selesai. Nomor yang sudah diberikan tetap.
-- =====================================================================
