-- (Bagian 1 dari 4: tabel dan fungsi permintaan; pagar pada fungsi lama ada di 20270301000001 sampai 20270301000003.)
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

