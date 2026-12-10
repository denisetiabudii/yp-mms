-- =====================================================================
-- Keputusan pemilik 2026-12-10:
--   * Akun TIDAK dinonaktifkan otomatis. Penanggung jawab utama yang lama tidak membuka aplikasi (batas diatur Super Admin,
--     awalnya 7 hari) ditandai: rapatnya yang akan/sedang berjalan masuk koordinasi dan Super Admin diberi tahu sekali.
--   * Pengganti yang ditetapkan saat menonaktifkan akun langsung menjadi penanggung jawab utama.
--   * Nama akun nonaktif tetap dapat ditampilkan kepada pengatur akses rapat (dengan keterangan), bukan "tidak tersedia".
-- Aktivitas dicatat di tabel tersendiri: mengubah baris profiles dapat memutus sesi pengguna.
-- =====================================================================

begin;

create table public.user_activity (
  user_id          uuid primary key references public.profiles (id) on delete cascade,
  last_seen_at     timestamptz not null default now(),
  idle_notified_at timestamptz
);
alter table public.user_activity enable row level security;
revoke all on public.user_activity from public, anon, authenticated;

-- Akun yang sudah ada dihitung mulai sekarang, supaya tidak ada yang langsung ditandai.
insert into public.user_activity (user_id) select p.id from public.profiles p where p.is_active;

create function public.touch_last_seen()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_session_valid() then
    return;
  end if;

  insert into public.user_activity as a (user_id) values ((select auth.uid()))
  on conflict (user_id) do update set last_seen_at = now(), idle_notified_at = null
   where a.last_seen_at < now() - interval '1 hour' or a.idle_notified_at is not null;
end;
$$;

-- Diaktifkan kembali: hitungan mulai lagi.
create function public.profiles_reset_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.is_active and not old.is_active then
    insert into public.user_activity (user_id) values (new.id)
    on conflict (user_id) do update set last_seen_at = now(), idle_notified_at = null;
  end if;

  return null;
end;
$$;
create trigger profiles_reset_activity after update of is_active on public.profiles
  for each row execute function public.profiles_reset_activity();

create function public.primary_idle_days()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select (s.value #>> '{}')::integer from public.app_settings s where s.key = 'primary_idle_days'), 7);
$$;

create function public.admin_set_primary_idle_days(p_days integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if p_days is null or p_days not between 1 and 90 then
    raise exception 'Batas harus 1 sampai 90 hari.' using errcode = '22023';
  end if;

  insert into public.app_settings (key, value) values ('primary_idle_days', to_jsonb(p_days))
  on conflict (key) do update set value = excluded.value;

  perform public.write_audit('Ubah', 'Pengaturan', 'Batas penanggung jawab tidak aktif', 'Batas diubah menjadi ' || p_days || ' hari.');
end;
$$;

create function public.user_is_idle(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select coalesce(a.last_seen_at, p.created_at) < now() - make_interval(days => public.primary_idle_days())
      from public.profiles p
      left join public.user_activity a on a.user_id = p.id
     where p.id = p_user and p.is_active
  ), false);
$$;

-- Perlu koordinasi: tidak ada penanggung jawab utama yang layak, atau yang utama lama tidak aktif pada rapat yang belum selesai.
create function public.meeting_needs_coordination(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select not public.has_primary_manager(m.id, m.org_node_id)
           or (m.status in ('dijadwalkan', 'berlangsung')
               and exists (select 1 from public.meeting_managers mm
                            where mm.meeting_id = m.id and mm.is_primary and public.user_is_idle(mm.user_id)))
      from public.meetings m
     where m.id = p_meeting and m.deleted_at is null
  ), false);
$$;

create or replace function public.admin_orphaned_meetings()
returns table (meeting_id uuid, meeting_number text, classification text, unit_name text, starts_at timestamptz, created_at timestamptz,
               created_by_name text, primary_name text, primary_placement text, primary_status text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  return query
    select m.id, m.meeting_number, m.classification::text, n.name, m.starts_at, m.created_at,
           (select c.full_name || case when c.is_active then '' else ' (akun nonaktif)' end from public.profiles c where c.id = m.created_by),
           p.full_name, public.person_position_label(p.id),
           case when p.id is null then 'belum ada penanggung jawab'
                when not p.is_active then 'akun nonaktif'
                when p.role not in ('direktur_unit', 'manager', 'kepala_divisi') then 'tidak lagi berperan pengelola'
                when not public.has_primary_manager(m.id, m.org_node_id) then 'cakupannya tidak lagi meliputi rapat'
                else 'tidak membuka aplikasi lebih dari ' || public.primary_idle_days() || ' hari' end
      from public.meetings m
      join public.org_nodes n on n.id = m.org_node_id
      left join public.meeting_managers mm on mm.meeting_id = m.id and mm.is_primary
      left join public.profiles p on p.id = mm.user_id
     where m.deleted_at is null and m.status <> 'dibatalkan' and public.meeting_needs_coordination(m.id)
     order by m.starts_at desc
     limit 200;
end;
$$;

create or replace function public.admin_orphan_candidates(p_meeting uuid)
returns table (user_id uuid, full_name text, position_label text, can_manage boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_node uuid;
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select m.org_node_id into v_node from public.meetings m
   where m.id = p_meeting and public.meeting_needs_coordination(m.id);

  if v_node is null then
    raise exception 'Rapat ini tidak memerlukan koordinasi.' using errcode = 'P0002';
  end if;

  return query
    select p.id, p.full_name, public.person_position_label(p.id), public.is_eligible_manager(p.id, v_node)
      from public.profiles p
     where p.is_active and p.role <> 'super_admin'
     order by p.full_name, p.id;
end;
$$;

create or replace function public.admin_set_meeting_primary(p_meeting uuid, p_user uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m   public.meetings;
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_note, ''))) not between 5 and 300 then
    raise exception 'Catatan koordinasi wajib diisi (5 sampai 300 karakter).' using errcode = '22023';
  end if;

  select * into v_m from public.meetings where id = p_meeting and deleted_at is null for update;

  if not found then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;
  if not public.meeting_needs_coordination(v_m.id) then
    raise exception 'Rapat ini sudah punya penanggung jawab utama.' using errcode = '42501';
  end if;
  if p_user is null or not public.is_eligible_manager(p_user, v_m.org_node_id) then
    raise exception 'Penanggung jawab harus pengelola aktif yang cakupannya meliputi rapat.' using errcode = '22023';
  end if;

  insert into public.meeting_managers (meeting_id, user_id, assigned_by) values (v_m.id, p_user, v_uid)
  on conflict (meeting_id, user_id) do nothing;
  delete from public.meeting_access a where a.meeting_id = v_m.id and a.user_id = p_user;
  update public.meeting_managers mm set is_primary = false where mm.meeting_id = v_m.id and mm.is_primary;
  update public.meeting_managers mm set is_primary = true where mm.meeting_id = v_m.id and mm.user_id = p_user;

  perform public.write_audit('Koordinasi penanggung jawab', 'Rapat', coalesce(v_m.meeting_number, 'Rapat'),
    'Super Admin menetapkan penanggung jawab utama. Catatan: ' || btrim(p_note));
  perform public.notify_meeting(v_m.id, array[p_user], 'undangan', 'Anda ditetapkan sebagai penanggung jawab utama rapat "' || v_m.title || '".');
end;
$$;

create or replace function public.admin_grant_meeting_access(p_meeting uuid, p_user uuid, p_can_edit boolean, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m   public.meetings;
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_note, ''))) not between 5 and 300 then
    raise exception 'Catatan koordinasi wajib diisi (5 sampai 300 karakter).' using errcode = '22023';
  end if;

  select * into v_m from public.meetings where id = p_meeting and deleted_at is null for update;

  if not found then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;
  if not public.meeting_needs_coordination(v_m.id) then
    raise exception 'Rapat ini sudah punya penanggung jawab utama.' using errcode = '42501';
  end if;
  if p_user is null or not exists (select 1 from public.profiles p where p.id = p_user and p.is_active and p.role <> 'super_admin') then
    raise exception 'Pengguna harus aktif.' using errcode = '22023';
  end if;
  if exists (select 1 from public.meeting_access a where a.meeting_id = v_m.id and a.user_id = p_user) then
    raise exception 'Pengguna ini sudah memiliki izin akses.' using errcode = '22023';
  end if;

  insert into public.meeting_access (meeting_id, user_id, granted_by, note, can_edit)
  values (v_m.id, p_user, v_uid, btrim(p_note), coalesce(p_can_edit, false));

  perform public.write_audit('Koordinasi akses', 'Rapat', coalesce(v_m.meeting_number, 'Rapat'),
    'Super Admin memberi izin ' || case when p_can_edit then 'edit' else 'baca' end || '. Catatan: ' || btrim(p_note));
  perform public.notify_meeting(v_m.id, array[p_user], 'undangan',
    'Anda diberi akses ' || case when p_can_edit then 'edit ' else '' end || 'ke rapat "' || v_m.title || '".');
end;
$$;

-- Satu pemberitahuan per masa tidak aktif (penanda dibersihkan saat orangnya membuka aplikasi lagi).
create function public.notify_idle_primaries()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_count integer := 0;
begin
  for r in
    select distinct mm.user_id, p.full_name
      from public.meeting_managers mm
      join public.meetings m on m.id = mm.meeting_id and m.deleted_at is null and m.status in ('dijadwalkan', 'berlangsung')
      join public.profiles p on p.id = mm.user_id
      left join public.user_activity a on a.user_id = mm.user_id
     where mm.is_primary and a.idle_notified_at is null and public.user_is_idle(mm.user_id)
  loop
    insert into public.notifications (recipient_id, kind, entity_type, message)
    select sa.id, 'permintaan', 'akses',
           left('Penanggung jawab utama ' || r.full_name || ' tidak membuka aplikasi lebih dari ' || public.primary_idle_days()
                || ' hari. ' || (select count(*) from public.meeting_managers x join public.meetings m on m.id = x.meeting_id
                                  where x.user_id = r.user_id and x.is_primary and m.deleted_at is null and m.status in ('dijadwalkan', 'berlangsung'))
                || ' rapat perlu koordinasi.', 2000)
      from public.profiles sa
     where sa.role = 'super_admin' and sa.is_active;

    insert into public.user_activity (user_id, last_seen_at, idle_notified_at)
    values (r.user_id, now() - make_interval(days => public.primary_idle_days() + 1), now())
    on conflict (user_id) do update set idle_notified_at = now();
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

create or replace function public.yp_maintenance_sweep()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_access integer := public.temp_access_sweep();
  v_drafts integer := public.work_drafts_sweep();
  v_handoffs integer := 0;
  v_notified integer := public.notify_due();
  v_idle integer := public.notify_idle_primaries();
  r record;
begin
  for r in select h.id, h.sender_id, h.meeting_id from public.draft_handoffs h where h.status = 'submitted' and h.expires_at <= now() for update skip locked loop
    update public.draft_handoffs set status = 'expired', payload = '{}'::jsonb, decided_at = now() where id = r.id;
    perform public.handoff_audit('Penyerahan draf berakhir', r.sender_id, r.meeting_id, 'Penyerahan draf kedaluwarsa tanpa keputusan');
    v_handoffs := v_handoffs + 1;
  end loop;

  return jsonb_build_object('temp_access_expired', v_access, 'drafts_expired', v_drafts, 'handoffs_expired', v_handoffs, 'notified', v_notified, 'idle_primaries', v_idle);
end;
$$;

-- Pengganti langsung menjadi penanggung jawab utama bila yang diganti adalah yang utama (atau tidak ada utama yang layak).
create or replace function public.admin_deactivate_with_replacement(p_user uuid, p_replacements jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_needed uuid[];
  v_given  uuid[];
  v_item   jsonb;
  v_m      public.meetings;
  v_new    uuid;
  v_primary boolean;
begin
  if v_uid is null or not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if p_user is null or p_user = v_uid then
    raise exception 'Anda tidak dapat menonaktifkan akun sendiri.' using errcode = '22023';
  end if;
  if p_replacements is null or jsonb_typeof(p_replacements) <> 'array' or jsonb_array_length(p_replacements) > 500 then
    raise exception 'Data pengganti tidak valid.' using errcode = '22023';
  end if;

  select coalesce(array_agg((e ->> 'meeting_id')::uuid order by (e ->> 'meeting_id')::uuid), '{}')
    into v_given from jsonb_array_elements(p_replacements) as e;

  -- Urutan kunci sama dengan fungsi rapat (baris rapat lebih dahulu, lalu kunci tanggung jawab) agar tidak saling menunggu.
  perform 1 from public.meetings m where m.id = any (v_given) order by m.id for update;
  perform public.lock_meeting_responsibility();

  -- Dibaca SETELAH kunci.
  select coalesce(array_agg(b.meeting_id order by b.meeting_id), '{}') into v_needed
    from public.admin_responsibility_blockers(p_user) as b;

  if v_given is distinct from v_needed then
    raise exception 'Tetapkan tepat satu pengganti untuk setiap rapat Rahasia yang hanya dikelola pengguna ini.' using errcode = '22023';
  end if;

  for v_item in select * from jsonb_array_elements(p_replacements) loop
    select * into v_m from public.meetings where id = (v_item ->> 'meeting_id')::uuid;
    v_new := (v_item ->> 'user_id')::uuid;

    if v_new is null or v_new = p_user or not public.is_eligible_manager(v_new, v_m.org_node_id) then
      raise exception 'Pengganti harus pengelola aktif yang cakupannya meliputi rapat.' using errcode = '22023';
    end if;

    v_primary := exists (select 1 from public.meeting_managers mm where mm.meeting_id = v_m.id and mm.user_id = p_user and mm.is_primary)
                 or not public.has_primary_manager(v_m.id, v_m.org_node_id);

    -- Pengalihan: pengganti ditetapkan, lalu pemegang lama dicabut (diaktifkan lagi tidak mengembalikan wewenang ini).
    insert into public.meeting_managers (meeting_id, user_id, assigned_by) values (v_m.id, v_new, v_uid)
    on conflict (meeting_id, user_id) do nothing;
    delete from public.meeting_managers mm where mm.meeting_id = v_m.id and mm.user_id = p_user;

    if v_primary then
      update public.meeting_managers mm set is_primary = false where mm.meeting_id = v_m.id and mm.is_primary and mm.user_id <> v_new;
      update public.meeting_managers mm set is_primary = true where mm.meeting_id = v_m.id and mm.user_id = v_new and not mm.is_primary;
    end if;

    perform public.notify_meeting(v_m.id, array[v_new], 'undangan',
      'Anda ditetapkan sebagai penanggung jawab ' || case when v_primary then 'utama ' else '' end || 'rapat "' || v_m.title || '".');
  end loop;

  perform public.admin_set_user_active(p_user, false);

  if cardinality(v_needed) > 0 then
    perform public.write_audit(
      'Pemulihan penanggung jawab', 'Pengguna',
      (select p.full_name from public.profiles p where p.id = p_user),
      'Pengganti penanggung jawab ditetapkan saat akun dinonaktifkan: ' || cardinality(v_needed) || ' rapat Rahasia.');
  end if;
end;
$$;

-- Nama orang pada pengaturan akses satu rapat, termasuk yang akunnya nonaktif. Hanya untuk pengatur akses rapat itu.
create function public.meeting_people_names(p_meeting uuid)
returns table (user_id uuid, full_name text, is_active boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.full_name, p.is_active
    from public.profiles p
   where public.can_manage_access(p_meeting)
     and (exists (select 1 from public.meeting_managers mm where mm.meeting_id = p_meeting and mm.user_id = p.id)
          or exists (select 1 from public.meeting_access a where a.meeting_id = p_meeting and a.user_id = p.id));
$$;

revoke all on function public.touch_last_seen(), public.admin_set_primary_idle_days(integer), public.primary_idle_days(),
  public.meeting_people_names(uuid) from public, anon;
grant execute on function public.touch_last_seen(), public.admin_set_primary_idle_days(integer), public.primary_idle_days(),
  public.meeting_people_names(uuid) to authenticated;
revoke all on function public.profiles_reset_activity(), public.user_is_idle(uuid), public.meeting_needs_coordination(uuid),
  public.notify_idle_primaries() from public, anon, authenticated;

commit;

-- =====================================================================
-- ROLLBACK (manual): jalankan ulang fungsi sebelumnya (20261229000000, 20261230000000, 20261219000000), drop trigger
-- profiles_reset_activity, fungsi baru, dan tabel user_activity.
-- =====================================================================
