-- =====================================================================
-- YP-MMS — pekerjaan belum selesai yang dapat dipulihkan, pemberitahuan perubahan akun, dan akses sementara (Item 12B)
-- Prasyarat: audit actor model (20261212000000), meetings core, minutes.
--
-- Prinsip yang diterapkan:
--   1. Pekerjaan bermakna yang belum selesai disimpan di SERVER (work_drafts), milik pengguna itu sendiri. Isi draf hanya dapat
--      dibaca pemiliknya: Super Admin (administratif murni) dan pengguna lain tidak. Draf dipertahankan sampai dilanjutkan,
--      dibuang secara eksplisit, atau 30 hari sejak perubahan terakhir. Sesudah itu isinya dikosongkan (hanya sisa baris
--      tanpa isi untuk jejak, dihapus setelah 90 hari).
--   2. Perubahan akun oleh Super Admin (peran, penugasan, penonaktifan) mengakhiri sesi akun terdampak SAJA dan menulis
--      pemberitahuan akun (account_notices) dalam transaksi yang sama. Pemberitahuan itu dikirim real-time lewat Supabase
--      Realtime ke pengguna yang sedang terhubung. Teksnya akurat dan tidak memuat judul rapat atau isi apa pun.
--   3. Akses sementara hanya untuk SATU rapat yang menjadi pokok pekerjaan tertunda pemohon, hanya-baca, dengan persetujuan
--      Super Admin yang eksplisit, kedaluwarsa otomatis (1-72 jam), dapat dicabut, dan setiap langkahnya diaudit.
--
-- Perbaikan sekaligus: admin_set_user_assignments tidak pernah mengakhiri sesi, padahal aplikasi mencatat "Sesi dicabut".
-- Sekarang fungsi itu benar-benar mengakhiri sesi bila penugasan berubah dan mengembalikan apakah ada perubahan.
-- =====================================================================

begin;

-- 1. Pekerjaan belum selesai --------------------------------------------------------------------------------------------
create table public.work_drafts (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references public.profiles (id) on delete cascade,
  kind        text not null check (kind in ('meeting_new', 'meeting_edit')),
  subject_id  uuid references public.meetings (id) on delete cascade,
  label       text not null check (char_length(label) between 1 and 80),
  payload     jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 200000),
  row_version integer not null default 1,
  status      text not null default 'active' check (status in ('active', 'resumed', 'discarded', 'expired')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '30 days',
  check ((kind = 'meeting_edit') = (subject_id is not null))
);

-- Satu draf aktif per jenis (dan rapat) untuk setiap pemilik.
create unique index work_drafts_one_active on public.work_drafts (owner_id, kind, coalesce(subject_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where status = 'active';
create index work_drafts_owner_idx on public.work_drafts (owner_id, updated_at desc);

alter table public.work_drafts enable row level security;

create policy "work_drafts_select_own" on public.work_drafts
  for select to authenticated using (owner_id = (select auth.uid()) and (select public.is_session_valid()));

revoke all on public.work_drafts from anon, authenticated;
grant select on public.work_drafts to authenticated;

-- Daftar draf aktif milik pemanggil. Tanpa isi; menandai apakah materi pokoknya masih dapat dibuka.
create function public.work_draft_list()
returns table (id uuid, kind text, subject_id uuid, label text, row_version integer, updated_at timestamptz, expires_at timestamptz, accessible boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or not public.is_session_valid() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  -- Kedaluwarsa dikosongkan saat dibaca (tidak bergantung pada penjadwal).
  update public.work_drafts d set status = 'expired', payload = '{}'::jsonb, updated_at = now()
   where d.owner_id = v_uid and d.status = 'active' and d.expires_at <= now();

  return query
    select d.id, d.kind, d.subject_id, d.label, d.row_version, d.updated_at, d.expires_at,
           (d.kind = 'meeting_new' or public.can_view_meeting(d.subject_id))
      from public.work_drafts d
     where d.owner_id = v_uid and d.status = 'active'
     order by d.updated_at desc;
end;
$$;

revoke all on function public.work_draft_list() from public, anon;
grant execute on function public.work_draft_list() to authenticated;

-- Simpan/ubah draf. p_id null = buat. Perubahan memakai versi yang diharapkan (dua tab/perangkat tidak saling menimpa diam-diam).
create function public.work_draft_save(p_id uuid, p_kind text, p_subject uuid, p_label text, p_payload jsonb, p_expected_version integer)
returns table (id uuid, row_version integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.work_drafts;
begin
  if v_uid is null or not public.is_session_valid() or not public.is_workflow_user() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if p_kind not in ('meeting_new', 'meeting_edit') or (p_kind = 'meeting_edit') <> (p_subject is not null) then
    raise exception 'Jenis draf tidak valid.' using errcode = '22023';
  end if;
  if p_kind = 'meeting_edit' and not public.can_view_meeting(p_subject) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if p_label is null or char_length(btrim(p_label)) not between 1 and 80 or p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Data draf tidak valid.' using errcode = '22023';
  end if;

  if p_id is null then
    begin
      insert into public.work_drafts (owner_id, kind, subject_id, label, payload)
      values (v_uid, p_kind, p_subject, btrim(p_label), p_payload)
      returning * into v_row;
    exception when unique_violation then
      raise exception 'Draf lain sudah ada; muat ulang untuk melanjutkannya.' using errcode = 'YP001';
    end;
  else
    update public.work_drafts d
       set payload = p_payload, label = btrim(p_label), row_version = d.row_version + 1, updated_at = now(), expires_at = now() + interval '30 days'
     where d.id = p_id and d.owner_id = v_uid and d.status = 'active' and d.row_version = p_expected_version
    returning * into v_row;

    if v_row.id is null then
      raise exception 'Draf berubah di tempat lain atau sudah ditutup.' using errcode = 'YP001';
    end if;
  end if;

  return query select v_row.id, v_row.row_version;
end;
$$;

revoke all on function public.work_draft_save(uuid, text, uuid, text, jsonb, integer) from public, anon;
grant execute on function public.work_draft_save(uuid, text, uuid, text, jsonb, integer) to authenticated;

-- Menutup draf: dilanjutkan sampai selesai ('resumed') atau dibuang ('discarded'). Isi dikosongkan.
create function public.work_draft_close(p_id uuid, p_outcome text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or not public.is_session_valid() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if p_outcome not in ('resumed', 'discarded') then
    raise exception 'Hasil tidak valid.' using errcode = '22023';
  end if;

  update public.work_drafts d set status = p_outcome, payload = '{}'::jsonb, updated_at = now()
   where d.id = p_id and d.owner_id = (select auth.uid()) and d.status = 'active';
end;
$$;

revoke all on function public.work_draft_close(uuid, text) from public, anon;
grant execute on function public.work_draft_close(uuid, text) to authenticated;

-- Penyapuan retensi (server aplikasi / penjadwal): kedaluwarsakan draf lewat batas, hapus sisa baris tanpa isi > 90 hari.
create function public.work_drafts_sweep()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.work_drafts d set status = 'expired', payload = '{}'::jsonb, updated_at = now() where d.status = 'active' and d.expires_at <= now();
  get diagnostics v_count = row_count;
  delete from public.work_drafts d where d.status <> 'active' and d.updated_at < now() - interval '90 days';

  return v_count;
end;
$$;

revoke all on function public.work_drafts_sweep() from public, anon, authenticated;
grant execute on function public.work_drafts_sweep() to service_role;

-- 2. Pemberitahuan perubahan akun ---------------------------------------------------------------------------------------
create table public.account_notices (
  id             uuid primary key default gen_random_uuid(),
  recipient_id   uuid not null references public.profiles (id) on delete cascade,
  kind           text not null check (kind in ('perubahan_peran', 'penugasan_diubah', 'akun_dinonaktifkan')),
  message        text not null check (char_length(message) between 1 and 600),
  pending_count  integer not null default 0 check (pending_count >= 0),
  created_at     timestamptz not null default now(),
  read_at        timestamptz
);

create index account_notices_recipient_idx on public.account_notices (recipient_id, created_at desc);

alter table public.account_notices enable row level security;

-- Tanpa syarat sesi sah: pemberitahuan justru sampai SESUDAH sesi diakhiri. Hanya milik sendiri.
create policy "account_notices_select_own" on public.account_notices
  for select to authenticated using (recipient_id = (select auth.uid()));

revoke all on public.account_notices from anon, authenticated;
grant select on public.account_notices to authenticated;

do $pub$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.account_notices;
  end if;
end
$pub$;

create function public.account_role_label(p_role public.app_role)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_role
    when 'super_admin' then 'Super Admin Grup'
    when 'ceo' then 'CEO Grup'
    when 'direktur_unit' then 'Direktur/Mudir Unit'
    when 'manager' then 'Manager'
    when 'kepala_divisi' then 'Kepala Divisi/Koordinator'
    when 'notulis' then 'Notulis'
    when 'staff' then 'Staff/Karyawan'
    else 'Pimpinan Rapat'
  end;
$$;

revoke all on function public.account_role_label(public.app_role) from public, anon, authenticated;

-- Pekerjaan belum selesai milik seseorang: draf aktif dan draf notulen yang ia tulis.
create function public.account_pending_work(p_user uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select (select count(*) from public.work_drafts d where d.owner_id = p_user and d.status = 'active' and d.expires_at > now())::integer
       + (select count(*) from public.meeting_minutes mm where mm.status = 'draft' and mm.updated_by = p_user)::integer;
$$;

revoke all on function public.account_pending_work(uuid) from public, anon, authenticated;

create function public.account_notice_create(p_user uuid, p_kind text, p_message text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pending integer := public.account_pending_work(p_user);
begin
  insert into public.account_notices (recipient_id, kind, message, pending_count)
  values (p_user, p_kind,
          p_message || case when v_pending > 0
            then ' ' || v_pending || ' pekerjaan belum selesai tersimpan di server dan dapat dilanjutkan setelah Anda masuk kembali.'
            else '' end,
          v_pending);
end;
$$;

revoke all on function public.account_notice_create(uuid, text, text) from public, anon, authenticated;

-- Peran atau status aktif diubah oleh orang lain: sesi sudah diakhiri (profiles_end_sessions); pemberitahuan dicatat bersamanya.
create function public.profiles_notice_on_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not distinct from new.id then
    return new;
  end if;

  if old.is_active and not new.is_active then
    perform public.account_notice_create(new.id, 'akun_dinonaktifkan',
      'Akun Anda dinonaktifkan oleh administrator dan sesi Anda diakhiri. Hubungi administrator untuk mengaktifkannya kembali.');
  elsif old.role is distinct from new.role then
    perform public.account_notice_create(new.id, 'perubahan_peran',
      'Peran akun Anda diubah dari ' || public.account_role_label(old.role) || ' menjadi ' || public.account_role_label(new.role)
      || ' oleh administrator dan sesi Anda diakhiri. Masuk kembali untuk melanjutkan.');
  end if;

  return new;
end;
$$;

revoke all on function public.profiles_notice_on_change() from public, anon, authenticated;

create trigger profiles_notice_on_change
  after update on public.profiles
  for each row
  when (old.role is distinct from new.role or old.is_active is distinct from new.is_active)
  execute function public.profiles_notice_on_change();

-- Penugasan: sekarang benar-benar mengakhiri sesi bila ada perubahan, dan mengembalikan apakah ada perubahan.
drop function public.admin_set_user_assignments(uuid, jsonb);

create function public.admin_set_user_assignments(p_user uuid, p_items jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer;
  v_added   integer;
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  if not exists (select 1 from public.profiles p where p.id = p_user) then
    raise exception 'Pengguna tidak ditemukan.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Format penugasan tidak valid.';
  end if;

  if jsonb_array_length(p_items) > 20 then
    raise exception 'Maksimal 20 penugasan per pengguna.';
  end if;

  if (select count(*) from jsonb_to_recordset(p_items) as x(org_node_id uuid, position_id uuid))
     <> (select count(*) from (
           select distinct x.org_node_id, x.position_id
             from jsonb_to_recordset(p_items) as x(org_node_id uuid, position_id uuid)
         ) d) then
    raise exception 'Ada penugasan ganda.';
  end if;

  delete from public.user_assignments ua
   where ua.user_id = p_user
     and not exists (
       select 1 from jsonb_to_recordset(p_items) as x(org_node_id uuid, position_id uuid)
        where x.org_node_id = ua.org_node_id and x.position_id = ua.position_id
     );
  get diagnostics v_deleted = row_count;

  insert into public.user_assignments (user_id, org_node_id, position_id)
  select p_user, x.org_node_id, x.position_id
    from jsonb_to_recordset(p_items) as x(org_node_id uuid, position_id uuid)
   where not exists (
     select 1 from public.user_assignments ua
      where ua.user_id = p_user
        and ua.org_node_id = x.org_node_id
        and ua.position_id = x.position_id
   );
  get diagnostics v_added = row_count;

  if v_deleted + v_added = 0 then
    return false;
  end if;

  -- Mengubah profil memicu profiles_end_sessions (sesi akun ini saja berakhir). Pemilik tidak dapat melakukannya sendiri.
  if p_user is distinct from (select auth.uid()) then
    update public.profiles set updated_at = now() where id = p_user;
    perform public.account_notice_create(p_user, 'penugasan_diubah',
      'Penugasan unit atau jabatan Anda diubah oleh administrator dan sesi Anda diakhiri. Masuk kembali untuk melanjutkan.');
  end if;

  return true;
end;
$$;

revoke execute on function public.admin_set_user_assignments(uuid, jsonb) from public, anon;
grant execute on function public.admin_set_user_assignments(uuid, jsonb) to authenticated;

create function public.account_notices_mark_read(p_ids uuid[])
returns void
language sql
security definer
set search_path = ''
as $$
  update public.account_notices n set read_at = now()
   where n.recipient_id = (select auth.uid()) and n.id = any (coalesce(p_ids, '{}')) and n.read_at is null
     and (select public.is_session_valid());
$$;

revoke all on function public.account_notices_mark_read(uuid[]) from public, anon;
grant execute on function public.account_notices_mark_read(uuid[]) to authenticated;

-- 3. Akses sementara ke satu rapat --------------------------------------------------------------------------------------
create table public.temp_access (
  id           uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles (id) on delete cascade,
  meeting_id   uuid not null references public.meetings (id) on delete cascade,
  reason       text not null check (char_length(btrim(reason)) between 5 and 500),
  status       text not null default 'requested' check (status in ('requested', 'approved', 'rejected', 'revoked', 'expired')),
  requested_at timestamptz not null default now(),
  decided_by   uuid references public.profiles (id) on delete set null,
  decided_at   timestamptz,
  expires_at   timestamptz
);

create unique index temp_access_one_open on public.temp_access (requester_id, meeting_id) where status in ('requested', 'approved');
create index temp_access_status_idx on public.temp_access (status, requested_at desc);

alter table public.temp_access enable row level security;

create policy "temp_access_select" on public.temp_access
  for select to authenticated using ((requester_id = (select auth.uid()) or (select public.is_super_admin())) and (select public.is_session_valid()));

revoke all on public.temp_access from anon, authenticated;
grant select on public.temp_access to authenticated;

-- Catatan audit milik fitur ini: pelaku, target, inisiator dan hasil diturunkan di database; judul rapat TIDAK dicatat.
create function public.temp_access_audit(p_action text, p_target uuid, p_meeting uuid, p_summary text, p_system boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := case when p_system then null else (select auth.uid()) end;
begin
  perform set_config('yp.audit_entity', p_target::text, true);

  insert into public.audit_logs (actor_id, actor_name, action, object_type, object_label, summary, entity_id, target_user_id, outcome)
  values (v_actor, coalesce((select p.full_name from public.profiles p where p.id = v_actor), 'Sistem'), p_action, 'Akun', 'Akses sementara',
          p_summary || ' (rapat #' || left(p_meeting::text, 8) || ').', p_target::text, p_target, 'berhasil');
end;
$$;

revoke all on function public.temp_access_audit(text, uuid, uuid, text, boolean) from public, anon, authenticated;

-- Penyapuan kedaluwarsa. Akses berakhir tepat pada expires_at (diperiksa saat dipakai); penyapuan hanya menutup statusnya dan mengauditnya.
create function public.temp_access_sweep()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_count integer := 0;
begin
  for r in select t.id, t.requester_id, t.meeting_id from public.temp_access t where t.status = 'approved' and t.expires_at <= now() for update skip locked loop
    update public.temp_access set status = 'expired' where id = r.id;
    perform public.temp_access_audit('Akses sementara berakhir', r.requester_id, r.meeting_id, 'Akses sementara berakhir otomatis', true);
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.temp_access_sweep() from public, anon;
grant execute on function public.temp_access_sweep() to authenticated, service_role;

-- Pemohon harus punya pekerjaan tertunda untuk RAPAT ITU: draf aktif miliknya atas rapat tsb, atau draf notulen yang ia tulis.
create function public.temp_access_request(p_meeting uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_id  uuid;
begin
  if v_uid is null or not public.is_session_valid() or not public.is_workflow_user() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 5 and 500 then
    raise exception 'Alasan harus 5 sampai 500 karakter.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.meetings m where m.id = p_meeting and m.deleted_at is null) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;
  if public.can_view_meeting(p_meeting) then
    raise exception 'Anda sudah memiliki akses ke rapat ini.' using errcode = '22023';
  end if;
  if not (exists (select 1 from public.work_drafts d where d.owner_id = v_uid and d.status = 'active' and d.kind = 'meeting_edit' and d.subject_id = p_meeting)
          or exists (select 1 from public.meeting_minutes mm where mm.meeting_id = p_meeting and mm.status = 'draft' and mm.updated_by = v_uid)) then
    raise exception 'Tidak ada pekerjaan tertunda Anda untuk rapat ini.' using errcode = '42501';
  end if;

  begin
    insert into public.temp_access (requester_id, meeting_id, reason) values (v_uid, p_meeting, btrim(p_reason)) returning id into v_id;
  exception when unique_violation then
    raise exception 'Permintaan akses untuk rapat ini sudah ada.' using errcode = '23505';
  end;

  perform public.temp_access_audit('Akses sementara diminta', v_uid, p_meeting, 'Permintaan akses sementara diajukan');

  return v_id;
end;
$$;

revoke all on function public.temp_access_request(uuid, text) from public, anon;
grant execute on function public.temp_access_request(uuid, text) to authenticated;

-- Hanya Super Admin. Baris dikunci, sehingga dua keputusan serentak tidak keduanya berlaku.
create function public.temp_access_decide(p_id uuid, p_approve boolean, p_hours integer default 24)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.temp_access;
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if p_approve and (p_hours is null or p_hours not between 1 and 72) then
    raise exception 'Durasi harus 1 sampai 72 jam.' using errcode = '22023';
  end if;

  select * into v_row from public.temp_access t where t.id = p_id for update;

  if not found then
    raise exception 'Permintaan tidak ditemukan.' using errcode = 'P0002';
  end if;
  if v_row.status <> 'requested' then
    raise exception 'Permintaan ini sudah diputuskan.' using errcode = 'YP001';
  end if;

  update public.temp_access
     set status = case when p_approve then 'approved' else 'rejected' end, decided_by = (select auth.uid()), decided_at = now(),
         expires_at = case when p_approve then now() + make_interval(hours => p_hours) end
   where id = p_id;

  perform public.temp_access_audit(case when p_approve then 'Akses sementara disetujui' else 'Akses sementara ditolak' end, v_row.requester_id, v_row.meeting_id,
    case when p_approve then 'Akses sementara hanya-baca disetujui selama ' || p_hours || ' jam' else 'Permintaan akses sementara ditolak' end);
end;
$$;

revoke all on function public.temp_access_decide(uuid, boolean, integer) from public, anon;
grant execute on function public.temp_access_decide(uuid, boolean, integer) to authenticated;

create function public.temp_access_revoke(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.temp_access;
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select * into v_row from public.temp_access t where t.id = p_id for update;

  if not found or v_row.status <> 'approved' then
    raise exception 'Tidak ada akses aktif untuk dicabut.' using errcode = 'YP001';
  end if;

  update public.temp_access set status = 'revoked', expires_at = now() where id = p_id;
  perform public.temp_access_audit('Akses sementara dicabut', v_row.requester_id, v_row.meeting_id, 'Akses sementara dicabut sebelum waktunya');
end;
$$;

revoke all on function public.temp_access_revoke(uuid) from public, anon;
grant execute on function public.temp_access_revoke(uuid) to authenticated;

-- Hanya baca, hanya rapat itu, hanya selama masih berlaku dan disetujui.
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
      and public.is_workflow_user()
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
        or exists (select 1 from public.temp_access ta
                    where ta.meeting_id = m.id and ta.requester_id = (select auth.uid())
                      and ta.status = 'approved' and ta.expires_at > now())
      )
    from public.meetings m
    where m.id = p_meeting
  ), false);
$$;

commit;

-- =====================================================================
-- ROLLBACK MANUAL: jalankan ulang can_view_meeting dan admin_set_user_assignments dari migrasi sebelumnya (20261206000000 dan
--   20261113000000); drop trigger profiles_notice_on_change on public.profiles; drop function public.profiles_notice_on_change(),
--   account_notice_create(uuid, text, text), account_pending_work(uuid), account_role_label(public.app_role),
--   account_notices_mark_read(uuid[]), work_draft_list(), work_draft_save(uuid, text, uuid, text, jsonb, integer),
--   work_draft_close(uuid, text), work_drafts_sweep(), temp_access_audit(text, uuid, uuid, text, boolean), temp_access_sweep(),
--   temp_access_request(uuid, text), temp_access_decide(uuid, boolean, integer), temp_access_revoke(uuid);
--   drop table public.temp_access, public.account_notices, public.work_drafts.
-- =====================================================================
