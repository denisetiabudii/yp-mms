-- Persetujuan penanggung jawab utama (2026-12-19, keputusan pemilik), mirip CEO yang menyetujui tindakan admin.
--   * Perubahan yang dilakukan penanggung jawab biasa atau moderator atas rapat (kehadiran orang lain, daftar peserta, ubah rapat, notulis,
--     pimpinan pengganti, izin akses, mulai atau selesaikan rapat, cakupan) ditolak database dengan kode YP003. Aplikasi mengubahnya menjadi
--     PERMINTAAN (meeting_change_request).
--   * Penanggung jawab utama menyetujui atau menolak (meeting_change_decide). Saat disetujui, perubahannya dijalankan SEKALI atas namanya dan Audit
--     Log mencatat "Pengaju: ... · Penyetuju: ...".
--   * Supaya tidak ada tumpukan perubahan berulang: hanya SATU permintaan aktif per hal yang sama per rapat (indeks unik); permintaan baru
--     menggantikan yang lama (status "digantikan"). Permintaan ubah rapat dan daftar peserta kedaluwarsa bila rapatnya sudah berubah sejak diajukan,
--     dan semua permintaan kedaluwarsa setelah 7 hari.
--   * Tidak termasuk: penanggung jawab utama sendiri, dan mengisi kehadiran sendiri (sudah divalidasi penanggung jawab utama, 20270227000000).
-- Prasyarat: 20270228000000.

create table public.meeting_change_requests (
  id            uuid primary key default gen_random_uuid(),
  meeting_id    uuid not null references public.meetings (id) on delete cascade,
  action        text not null check (action in ('atur_kehadiran', 'daftar_peserta', 'ubah_rapat', 'tetapkan_notulis', 'ganti_pimpinan', 'beri_akses', 'cabut_akses', 'ubah_status', 'ubah_cakupan', 'validasi_kehadiran')),
  target_key    text not null default '',
  args          jsonb not null,
  summary       text not null check (char_length(summary) between 3 and 500),
  requested_by  uuid not null references public.profiles (id) on delete cascade,
  status        text not null default 'menunggu' check (status in ('menunggu', 'dilaksanakan', 'ditolak', 'digantikan', 'kedaluwarsa', 'dibatalkan')),
  base_version  integer,
  decided_by    uuid references public.profiles (id) on delete set null,
  decided_at    timestamptz,
  decision_note text check (decision_note is null or char_length(decision_note) <= 500),
  created_at    timestamptz not null default now()
);

create unique index meeting_change_requests_one_active on public.meeting_change_requests (meeting_id, action, target_key) where status = 'menunggu';
create index meeting_change_requests_meeting_idx on public.meeting_change_requests (meeting_id, created_at desc);

alter table public.meeting_change_requests enable row level security;

create policy "meeting_change_requests_select" on public.meeting_change_requests
  for select to authenticated
  using ((select public.is_session_valid()) and (requested_by = (select auth.uid()) or (select public.is_primary_manager(meeting_id))));

revoke all on public.meeting_change_requests from anon, authenticated;
grant select on public.meeting_change_requests to authenticated;

create trigger meeting_change_requests_lock_guard before insert or update or delete on public.meeting_change_requests for each row execute function public.meeting_lock_guard();

-- Pemanggil terikat persetujuan: penanggung jawab biasa atau moderator rapat ini (bukan penanggung jawab utama).
create or replace function public.meeting_approval_bound(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.can_view_meeting(p_meeting)
     and not public.is_primary_manager(p_meeting)
     and (public.can_manage_access(p_meeting)
          or exists (select 1 from public.meetings m where m.id = p_meeting and m.moderator_id = (select auth.uid())));
$$;

create or replace function public.meeting_change_summary(p_action text, p_args jsonb)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select left(case p_action
    when 'atur_kehadiran' then 'Ubah kehadiran ' || coalesce((select p.full_name from public.profiles p where p.id = (p_args ->> 'user')::uuid), '(peserta)') || ' menjadi ' || coalesce(p_args ->> 'status', '?')
    when 'daftar_peserta' then 'Ubah daftar peserta dan kehadiran (' || coalesce(jsonb_array_length(p_args -> 'rows'), 0) || ' orang)'
    when 'ubah_rapat' then 'Ubah rapat: ' || coalesce(p_args ->> 'title', '(tanpa judul)')
    when 'tetapkan_notulis' then 'Tetapkan ' || coalesce((select p.full_name from public.profiles p where p.id = (p_args ->> 'user')::uuid), '(pengguna)') || ' sebagai notulis'
    when 'ganti_pimpinan' then 'Ganti pimpinan rapat menjadi ' || coalesce((select p.full_name from public.profiles p where p.id = (p_args ->> 'user')::uuid), '(pengguna)')
    when 'beri_akses' then 'Beri akses ' || case when coalesce((p_args ->> 'can_edit')::boolean, false) then '(boleh edit) ' else '(lihat saja) ' end || coalesce((select p.full_name from public.profiles p where p.id = (p_args ->> 'user')::uuid), '(pengguna)')
    when 'cabut_akses' then 'Cabut akses ' || coalesce((select p.full_name from public.profiles p where p.id = (p_args ->> 'user')::uuid), '(pengguna)')
    when 'ubah_status' then case when p_args ->> 'to' = 'selesai' then 'Selesaikan rapat' else 'Mulai rapat' end
    when 'validasi_kehadiran' then case when nullif(p_args ->> 'user', '') is null then 'Validasi semua kehadiran yang menunggu' else 'Validasi kehadiran ' || coalesce((select p.full_name from public.profiles p where p.id = (p_args ->> 'user')::uuid), '(peserta)') end
    when 'ubah_cakupan' then 'Ubah cakupan rapat (' || coalesce(jsonb_array_length(p_args -> 'nodes'), 0) || ' node)'
    else p_action end, 500);
$$;

revoke all on function public.meeting_approval_bound(uuid) from public, anon;
revoke all on function public.meeting_change_summary(text, jsonb) from public, anon, authenticated;
grant execute on function public.meeting_approval_bound(uuid) to authenticated;

create or replace function public.meeting_change_request(p_meeting uuid, p_action text, p_args jsonb, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := (select auth.uid());
  v_m       public.meetings;
  v_key     text;
  v_summary text;
  v_id      uuid;
  v_to      uuid[];
begin
  if v_uid is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;

  select * into v_m from public.meetings where id = p_meeting for update;

  if not public.meeting_approval_bound(p_meeting) then
    raise exception 'Perubahan ini tidak memerlukan permintaan, atau Anda tidak berwenang mengajukannya.' using errcode = '42501';
  end if;
  if public.meeting_locked(p_meeting) then
    raise exception 'Rapat ini terkunci. Tidak ada yang dapat mengubahnya, termasuk penanggung jawab utama.' using errcode = '55000';
  end if;
  if p_action is null or p_args is null or jsonb_typeof(p_args) <> 'object' then
    raise exception 'Permintaan tidak valid.' using errcode = '22023';
  end if;
  -- Moderator hanya mengurus kehadiran.
  if v_m.moderator_id = v_uid and not public.can_manage_access(p_meeting) and p_action not in ('atur_kehadiran', 'daftar_peserta', 'validasi_kehadiran') then
    raise exception 'Moderator hanya dapat mengajukan perubahan kehadiran.' using errcode = '42501';
  end if;

  v_key := case when p_action in ('atur_kehadiran', 'beri_akses', 'cabut_akses', 'validasi_kehadiran') then coalesce(p_args ->> 'user', '') else '' end;
  v_summary := public.meeting_change_summary(p_action, p_args);

  -- Satu permintaan aktif per hal yang sama: yang lama digantikan.
  update public.meeting_change_requests
     set status = 'digantikan', decided_at = now(), decision_note = 'Digantikan oleh permintaan yang lebih baru.'
   where meeting_id = p_meeting and action = p_action and target_key = v_key and status = 'menunggu';

  insert into public.meeting_change_requests (meeting_id, action, target_key, args, summary, requested_by, base_version)
  values (p_meeting, p_action, v_key, p_args - 'base_version', v_summary, v_uid,
          case when p_action in ('daftar_peserta', 'ubah_rapat') then coalesce((p_args ->> 'base_version')::integer, v_m.row_version) end)
  returning id into v_id;

  v_to := array(select mm.user_id from public.meeting_managers mm where mm.meeting_id = p_meeting and mm.is_primary);
  if cardinality(v_to) = 0 then
    v_to := array(select mm.user_id from public.meeting_managers mm where mm.meeting_id = p_meeting);
  end if;

  perform public.notify_meeting(p_meeting, v_to, 'permintaan', 'Permintaan perubahan menunggu persetujuan Anda: ' || v_summary);
  perform public.write_audit('Ajukan', 'Rapat', public.meeting_label(v_m.classification, v_m.title), 'Perubahan diajukan untuk persetujuan penanggung jawab utama.',
    jsonb_build_array(jsonb_build_object('field', 'ID rapat', 'before', null, 'after', p_meeting::text)));

  return v_id;
end;
$$;

create or replace function public.meeting_change_decide(p_id uuid, p_approve boolean, p_note text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := (select auth.uid());
  r      public.meeting_change_requests;
  v_m    public.meetings;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_me   text;
  v_req  text;
  v_a    jsonb;
  v_ver  integer;
begin
  select * into r from public.meeting_change_requests where id = p_id for update;

  if not found or v_uid is null or not public.can_view_meeting(r.meeting_id) then
    raise exception 'Permintaan tidak ditemukan.' using errcode = 'P0002';
  end if;
  if not public.is_primary_manager(r.meeting_id) then
    raise exception 'Hanya penanggung jawab utama yang memutuskan permintaan ini.' using errcode = '42501';
  end if;
  if r.status <> 'menunggu' then
    raise exception 'Permintaan ini sudah diputuskan atau tidak berlaku lagi.' using errcode = '55000';
  end if;
  if char_length(coalesce(v_note, '')) > 500 then
    raise exception 'Catatan maksimal 500 karakter.' using errcode = '22023';
  end if;

  select * into v_m from public.meetings where id = r.meeting_id for update;
  v_me := (select p.full_name from public.profiles p where p.id = v_uid);
  v_req := (select p.full_name from public.profiles p where p.id = r.requested_by);

  if not p_approve then
    update public.meeting_change_requests set status = 'ditolak', decided_by = v_uid, decided_at = now(), decision_note = v_note where id = p_id;
    perform public.notify_meeting(r.meeting_id, array[r.requested_by], 'permintaan', 'Permintaan ditolak: ' || r.summary || case when v_note is null then '' else '. Alasan: ' || v_note end);
    perform public.write_audit('Tolak', 'Rapat', public.meeting_label(v_m.classification, v_m.title), 'Permintaan perubahan ditolak penanggung jawab utama.',
      jsonb_build_array(jsonb_build_object('field', 'ID rapat', 'before', null, 'after', r.meeting_id::text)));

    return 'ditolak';
  end if;

  -- Kedaluwarsa: terlalu lama, atau rapatnya sudah berubah sejak diajukan (untuk yang menimpa seluruh isi).
  if r.created_at < now() - interval '7 days' or (r.base_version is not null and r.base_version is distinct from v_m.row_version) then
    update public.meeting_change_requests set status = 'kedaluwarsa', decided_by = v_uid, decided_at = now(),
           decision_note = 'Rapat sudah berubah sejak permintaan diajukan. Ajukan ulang.' where id = p_id;
    perform public.notify_meeting(r.meeting_id, array[r.requested_by], 'permintaan', 'Permintaan kedaluwarsa karena rapat sudah berubah, ajukan ulang: ' || r.summary);

    return 'kedaluwarsa';
  end if;

  v_a := r.args;
  v_ver := v_m.row_version;
  -- Audit mencatat pengaju dan penyetuju pada setiap baris perubahan ini.
  perform set_config('yp.approval_ctx', 'Pengaju: ' || coalesce(v_req, '?') || ' · Penyetuju: ' || coalesce(v_me, '?'), true);

  case r.action
    when 'atur_kehadiran' then
      perform public.meeting_set_attendance(r.meeting_id, (v_a ->> 'user')::uuid, v_a ->> 'status', v_a ->> 'note');
    when 'daftar_peserta' then
      perform public.meeting_save_roster(r.meeting_id, v_ver, v_a -> 'rows');
    when 'ubah_rapat' then
      perform public.meeting_save(r.meeting_id, v_ver, v_a ->> 'reason', v_a ->> 'title', v_a ->> 'purpose', v_a ->> 'type_code', (v_a ->> 'org_node')::uuid,
        (v_a ->> 'classification')::public.meeting_classification, (v_a ->> 'mode')::public.meeting_mode, v_a ->> 'location', v_a ->> 'url',
        (v_a ->> 'starts')::timestamptz, (v_a ->> 'ends')::timestamptz, (v_a ->> 'leader')::uuid, (v_a ->> 'notetaker')::uuid, (v_a ->> 'moderator')::uuid,
        coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(v_a -> 'participants') x), '{}'::uuid[]), coalesce(v_a -> 'agendas', '[]'::jsonb));
    when 'tetapkan_notulis' then
      perform public.meeting_set_notetaker(r.meeting_id, v_ver, (v_a ->> 'user')::uuid);
    when 'ganti_pimpinan' then
      perform public.meeting_replace_absent_leader(r.meeting_id, v_ver, (v_a ->> 'user')::uuid);
    when 'beri_akses' then
      perform public.meeting_grant_access(r.meeting_id, (v_a ->> 'user')::uuid, v_a ->> 'note', coalesce((v_a ->> 'can_edit')::boolean, false));
    when 'cabut_akses' then
      perform public.meeting_revoke_access(r.meeting_id, (v_a ->> 'user')::uuid);
    when 'ubah_status' then
      perform public.meeting_advance(r.meeting_id, v_ver, (v_a ->> 'to')::public.meeting_status);
    when 'validasi_kehadiran' then
      perform public.meeting_confirm_attendance(r.meeting_id, nullif(v_a ->> 'user', '')::uuid);
    when 'ubah_cakupan' then
      perform public.meeting_set_scope_nodes(r.meeting_id, coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(v_a -> 'nodes') x), '{}'::uuid[]));
  end case;

  update public.meeting_change_requests set status = 'dilaksanakan', decided_by = v_uid, decided_at = now(), decision_note = v_note where id = p_id;
  perform public.notify_meeting(r.meeting_id, array[r.requested_by], 'permintaan', 'Permintaan disetujui dan dilaksanakan: ' || r.summary);
  perform public.write_audit('Setujui', 'Rapat', public.meeting_label(v_m.classification, v_m.title), 'Permintaan perubahan disetujui penanggung jawab utama dan dilaksanakan.',
    jsonb_build_array(jsonb_build_object('field', 'ID rapat', 'before', null, 'after', r.meeting_id::text)));

  return 'dilaksanakan';
end;
$$;

create or replace function public.meeting_change_cancel(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  update public.meeting_change_requests
     set status = 'dibatalkan', decided_at = now()
   where id = p_id and requested_by = v_uid and status = 'menunggu';

  if not found then
    raise exception 'Permintaan tidak ditemukan atau sudah diputuskan.' using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.meeting_change_list(p_meeting uuid)
returns table (id uuid, action text, summary text, status text, requested_by uuid, requested_by_name text, created_at timestamptz,
               decided_by_name text, decided_at timestamptz, decision_note text, mine boolean, can_decide boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.action, r.summary,
         case when r.status = 'menunggu' and r.created_at < now() - interval '7 days' then 'kedaluwarsa' else r.status end,
         r.requested_by, (select p.full_name from public.profiles p where p.id = r.requested_by), r.created_at,
         (select p.full_name from public.profiles p where p.id = r.decided_by), r.decided_at, r.decision_note,
         r.requested_by = (select auth.uid()),
         r.status = 'menunggu' and r.created_at >= now() - interval '7 days' and public.is_primary_manager(r.meeting_id)
    from public.meeting_change_requests r
   where r.meeting_id = p_meeting and public.can_view_meeting(p_meeting)
     and (r.requested_by = (select auth.uid()) or public.is_primary_manager(p_meeting))
     and (r.status = 'menunggu' or r.created_at > now() - interval '7 days')
   order by r.created_at desc
   limit 30;
$$;

revoke all on function public.meeting_change_request(uuid, text, jsonb, text), public.meeting_change_decide(uuid, boolean, text), public.meeting_change_cancel(uuid), public.meeting_change_list(uuid) from public, anon;
grant execute on function public.meeting_change_request(uuid, text, jsonb, text), public.meeting_change_decide(uuid, boolean, text), public.meeting_change_cancel(uuid), public.meeting_change_list(uuid) to authenticated;

-- Pagar persetujuan pada fungsi yang sudah ada (disalin dari definisi terbarunya; hanya pemeriksaan YP003 yang ditambahkan).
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
  if public.meeting_approval_bound(p_meeting) then
    raise exception 'Perubahan ini memerlukan persetujuan penanggung jawab utama.' using errcode = 'YP003';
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
  if public.meeting_approval_bound(p_meeting) then
    raise exception 'Perubahan ini memerlukan persetujuan penanggung jawab utama.' using errcode = 'YP003';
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

  if p_notetaker is not null then
    -- Sama dengan pilihan di layar, tetapi kini ditegakkan database (celah B5 pada panduan uji serangan).
    if exists (select 1 from public.profiles p where p.id = p_notetaker and p.role in ('ceo', 'super_admin')) then
      raise exception 'CEO dan Super Admin tidak dapat menjadi notulis.' using errcode = '22023';
    end if;
    if not public.user_in_meeting_scope(p_notetaker, v_m.org_node_id) then
      raise exception 'Notulis harus berada di unit rapat ini, di bawahnya, atau di tingkat atasnya.' using errcode = '22023';
    end if;
    if v_m.classification <> 'umum'
       and not exists (select 1 from public.meeting_participants mp where mp.meeting_id = p_meeting and mp.user_id = p_notetaker) then
      raise exception 'Pada rapat Internal dan Rahasia, notulis dipilih dari peserta yang sudah diundang.' using errcode = '22023';
    end if;
  end if;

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
  if public.meeting_approval_bound(p_meeting) then
    raise exception 'Perubahan ini memerlukan persetujuan penanggung jawab utama.' using errcode = 'YP003';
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

create or replace function public.meeting_grant_access(p_meeting uuid, p_user uuid, p_note text, p_can_edit boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m   public.meetings;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_edit boolean := coalesce(p_can_edit, false);
begin
  if v_uid is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;
  if not public.can_manage_access(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if public.meeting_approval_bound(p_meeting) then
    raise exception 'Perubahan ini memerlukan persetujuan penanggung jawab utama.' using errcode = 'YP003';
  end if;

  select * into v_m from public.meetings where id = p_meeting for update;

  if not public.can_manage_access(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  if p_user is null or not exists (select 1 from public.profiles p where p.id = p_user and p.is_active) then
    raise exception 'Pengguna harus aktif.' using errcode = '22023';
  end if;
  if exists (select 1 from public.profiles p where p.id = p_user and p.role = 'super_admin')
     and not public.admin_covers_meeting_node(p_user, v_m.org_node_id) then
    raise exception 'Super Admin unit lain tidak dapat diberi akses ke rapat ini.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_user and p.role = 'super_admin')
     and not public.user_in_meeting_scope(p_user, v_m.org_node_id) then
    raise exception 'Pengguna di luar unit rapat ini tidak dapat diberi akses.' using errcode = '22023';
  end if;
  if v_edit and exists (select 1 from public.profiles p where p.id = p_user and p.role = 'super_admin') then
    raise exception 'Super Admin hanya dapat diberi akses baca.' using errcode = '22023';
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

  insert into public.meeting_access (meeting_id, user_id, granted_by, note, can_edit) values (p_meeting, p_user, v_uid, v_note, v_edit);

  if v_edit then
    perform public.write_audit('Beri izin edit', 'Rapat', public.meeting_label(v_m.classification, v_m.title), 'Izin edit rapat diberikan.');
  end if;

  perform public.notify_meeting(p_meeting, array[p_user], 'undangan',
    'Anda diberi akses ' || case when v_edit then 'edit ' else '' end || 'ke rapat "' || v_m.title || '".');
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
  if public.meeting_approval_bound(p_meeting) then
    raise exception 'Perubahan ini memerlukan persetujuan penanggung jawab utama.' using errcode = 'YP003';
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

create or replace function public.meeting_set_scope_nodes(p_meeting uuid, p_nodes uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_m     public.meetings;
  v_nodes uuid[] := coalesce((select array_agg(distinct n) from unnest(coalesce(p_nodes, '{}')) n), '{}');
begin
  if (select auth.uid()) is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;
  if not public.can_manage_meeting(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if public.meeting_approval_bound(p_meeting) then
    raise exception 'Perubahan ini memerlukan persetujuan penanggung jawab utama.' using errcode = 'YP003';
  end if;
  if cardinality(v_nodes) > 50 then
    raise exception 'Terlalu banyak node.' using errcode = '22023';
  end if;

  select * into v_m from public.meetings where id = p_meeting and deleted_at is null for update;

  if not found then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;
  if v_m.classification = 'rahasia' and cardinality(v_nodes) > 0 then
    raise exception 'Rapat Rahasia tidak memakai cakupan node.' using errcode = '22023';
  end if;
  if v_m.scope_nodes = v_nodes then
    return;
  end if;
  if cardinality(v_nodes) > 0 and exists (select 1 from unnest(v_nodes) s(id) join public.org_nodes n on n.id = s.id where not n.is_active) then
    raise exception 'Node nonaktif tidak dapat disertakan.' using errcode = '22023';
  end if;

  update public.meetings set scope_nodes = v_nodes where id = p_meeting;

  perform public.write_audit('Ubah cakupan', 'Rapat', public.meeting_label(v_m.classification, v_m.title), 'Node yang disertakan rapat diubah.',
    jsonb_build_array(jsonb_build_object('field', 'Jumlah node disertakan', 'before', cardinality(v_m.scope_nodes)::text, 'after', cardinality(v_nodes)::text)));
end;
$$;

create or replace function public.meeting_advance(p_meeting uuid, p_expected_version integer, p_to public.meeting_status)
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

  if not (v_m.leader_id = v_uid or public.can_manage_meeting(p_meeting)) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if v_m.leader_id is distinct from v_uid and public.meeting_approval_bound(p_meeting) then
    raise exception 'Perubahan ini memerlukan persetujuan penanggung jawab utama.' using errcode = 'YP003';
  end if;
  if not coalesce((v_m.status = 'dijadwalkan' and p_to = 'berlangsung') or (v_m.status = 'berlangsung' and p_to = 'selesai'), false) then
    raise exception 'Perubahan status rapat tidak diizinkan dari status saat ini.' using errcode = '55000';
  end if;
  if p_expected_version is distinct from v_m.row_version then
    raise exception 'Data rapat sudah berubah oleh pengguna lain. Muat ulang lalu coba lagi.' using errcode = 'YP001';
  end if;

  update public.meetings set status = p_to where id = p_meeting returning row_version into v_new;

  perform public.write_audit(
    'Ubah', 'Rapat', public.meeting_label(v_m.classification, v_m.title),
    case when p_to = 'berlangsung' then 'Rapat dimulai.' else 'Rapat diselesaikan.' end,
    jsonb_build_array(
      jsonb_build_object('field', 'ID rapat', 'before', null, 'after', p_meeting::text),
      jsonb_build_object('field', 'Status', 'before', v_m.status::text, 'after', p_to::text)
    )
  );

  return v_new;
end;
$$;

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
  if not public.can_set_attendance(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if public.meeting_approval_bound(p_meeting) then
    raise exception 'Perubahan ini memerlukan persetujuan penanggung jawab utama.' using errcode = 'YP003';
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
     and (p_user is null or user_id = p_user)
     and public.can_manage_attendance_of(p_meeting, user_id);
  get diagnostics v_n = row_count;

  if v_n = 0 then
    if p_user is not null and exists (select 1 from public.meeting_participants mp
                                       where mp.meeting_id = p_meeting and mp.user_id = p_user
                                         and mp.attendance_status in ('Hadir', 'Online', 'Terlambat') and mp.attendance_confirmed_at is null) then
      raise exception 'Hanya penanggung jawab utama yang dapat mengubah kehadiran penanggung jawab lain dan moderator; kehadiran peserta lain diubah penanggung jawab atau moderator.' using errcode = '42501';
    end if;
    raise exception 'Tidak ada kehadiran yang menunggu validasi.' using errcode = 'P0002';
  end if;

  perform public.write_audit(
    'Ubah', 'Kehadiran Rapat', public.meeting_label(v_m.classification, v_m.title), 'Kehadiran divalidasi penanggung jawab.',
    jsonb_build_array(jsonb_build_object('field', 'Kehadiran divalidasi', 'before', null, 'after', v_n::text))
  );

  return v_n;
end;
$$;

-- ROLLBACK (manual): jalankan ulang meeting_set_attendance dan meeting_save_roster (20270227000000), meeting_save (20261209000000), meeting_set_notetaker
-- (20261129000000), meeting_replace_absent_leader (20270220000000), meeting_grant_access (20270223000000), meeting_revoke_access (20261129000000),
-- meeting_set_scope_nodes (20270113000000), meeting_advance (20261122000000); lalu hapus tabel meeting_change_requests dan fungsi meeting_approval_bound,
-- meeting_change_summary, meeting_change_request, meeting_change_decide, meeting_change_cancel, meeting_change_list.
