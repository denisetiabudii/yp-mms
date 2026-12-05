-- =====================================================================
-- YP-MMS — invarian: setiap rapat Rahasia selalu memiliki penanggung jawab yang sah
-- Prasyarat: 20261129000000 (meeting_managers).
--
-- Ditegakkan pemicu constraint yang DITUNDA sampai commit, pada semua jalur yang dapat menghilangkan penanggung jawab:
-- daftar penanggung jawab, rapat (klasifikasi, unit, hapus lunak), profil (role, aktif), penugasan, dan pemindahan unit.
-- Pemeriksaan diserialkan dengan kunci penasihat transaksi yang diambil SEBELUM data apa pun dibaca: pada READ
-- COMMITTED setiap pernyataan sesudahnya melihat hasil transaksi yang lebih dulu commit. Tanpa urutan ini, pengalihan
-- dan penonaktifan yang bersamaan dapat sama-sama lolos.
--
-- Pemulihan: Super Admin dapat menonaktifkan penanggung jawab tunggal yang tidak tersedia atau diretas HANYA bila
-- pengganti yang layak ditetapkan dalam transaksi yang sama. Super Admin tidak memperoleh wewenang rapat apa pun.
-- Akibatnya: menonaktifkan, mengganti role, atau memindahkan SATU-SATUNYA penanggung jawab ditolak (YP002) sampai
-- tanggung jawab dialihkan; penonaktifan juga dapat lewat pemulihan di bawah.
-- =====================================================================

begin;

do $guard$
begin
  if to_regclass('public.meeting_managers') is null then
    raise exception 'Terapkan 20261129000000 lebih dahulu.';
  end if;
end
$guard$;

create function public.lock_meeting_responsibility()
returns void
language sql
volatile
set search_path = ''
as $$
  select pg_advisory_xact_lock(hashtextextended('yp.meeting_managers', 0));
$$;
revoke all on function public.lock_meeting_responsibility() from public, anon, authenticated;

create function public.assert_confidential_meetings_managed(p_meetings uuid[])
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_meetings is null or cardinality(p_meetings) = 0 then
    return;
  end if;

  -- Pemanggil (pemicu) sudah mengambil kunci sebelum menentukan rapat mana yang diperiksa; diambil lagi tidak berbahaya.
  perform public.lock_meeting_responsibility();

  if exists (
    select 1 from public.meetings m
     where m.id = any (p_meetings) and m.deleted_at is null and m.classification = 'rahasia'
       and not public.has_eligible_manager(m.id, m.org_node_id)
  ) then
    raise exception 'Rapat Rahasia harus selalu memiliki penanggung jawab aktif. Alihkan tanggung jawab lebih dahulu.' using errcode = 'YP002';
  end if;
end;
$$;
revoke all on function public.assert_confidential_meetings_managed(uuid[]) from public, anon, authenticated;

create function public.meeting_managers_keep_one()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.lock_meeting_responsibility(); -- dahulu: pernyataan berikutnya membaca keadaan sesudah kunci
  perform public.assert_confidential_meetings_managed(array[old.meeting_id]);
  return null;
end;
$$;
revoke all on function public.meeting_managers_keep_one() from public, anon, authenticated;
create constraint trigger meeting_managers_keep_one
  after delete or update on public.meeting_managers
  deferrable initially deferred
  for each row execute function public.meeting_managers_keep_one();

create function public.meetings_keep_manager()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.lock_meeting_responsibility(); -- dahulu: pernyataan berikutnya membaca keadaan sesudah kunci
  perform public.assert_confidential_meetings_managed(array[new.id]);
  return null;
end;
$$;
revoke all on function public.meetings_keep_manager() from public, anon, authenticated;
create constraint trigger meetings_keep_manager
  after insert or update of classification, org_node_id, deleted_at on public.meetings
  deferrable initially deferred
  for each row execute function public.meetings_keep_manager();

create function public.profiles_keep_meeting_manager()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.lock_meeting_responsibility(); -- dahulu: pernyataan berikutnya membaca keadaan sesudah kunci
  perform public.assert_confidential_meetings_managed(
    (select array_agg(mm.meeting_id) from public.meeting_managers mm where mm.user_id = new.id));
  return null;
end;
$$;
revoke all on function public.profiles_keep_meeting_manager() from public, anon, authenticated;
create constraint trigger profiles_keep_meeting_manager
  after update of role, is_active on public.profiles
  deferrable initially deferred
  for each row execute function public.profiles_keep_meeting_manager();

create function public.assignments_keep_meeting_manager()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.lock_meeting_responsibility(); -- dahulu: pernyataan berikutnya membaca keadaan sesudah kunci
  perform public.assert_confidential_meetings_managed(
    (select array_agg(mm.meeting_id) from public.meeting_managers mm where mm.user_id = old.user_id));
  return null;
end;
$$;
revoke all on function public.assignments_keep_meeting_manager() from public, anon, authenticated;
create constraint trigger assignments_keep_meeting_manager
  after update or delete on public.user_assignments
  deferrable initially deferred
  for each row execute function public.assignments_keep_meeting_manager();

create function public.org_nodes_keep_meeting_manager()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.lock_meeting_responsibility(); -- dahulu: pernyataan berikutnya membaca keadaan sesudah kunci
  perform public.assert_confidential_meetings_managed((select array_agg(distinct mm.meeting_id) from public.meeting_managers mm));
  return null;
end;
$$;
revoke all on function public.org_nodes_keep_meeting_manager() from public, anon, authenticated;
create constraint trigger org_nodes_keep_meeting_manager
  after update of parent_id on public.org_nodes
  deferrable initially deferred
  for each row execute function public.org_nodes_keep_meeting_manager();

-- ---- Pemulihan oleh Super Admin ----
-- Rapat Rahasia yang akan kehilangan penanggung jawab bila pengguna ini dinonaktifkan, beserta calon pengganti yang
-- layak. Hanya ID: Super Admin tidak memperoleh judul atau isi rapat.
create function public.admin_responsibility_blockers(p_user uuid)
returns table (meeting_id uuid, candidate_ids uuid[])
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
    select m.id,
           coalesce((select array_agg(p.id order by p.full_name, p.id) from public.profiles p
                      where p.id <> p_user and public.is_eligible_manager(p.id, m.org_node_id)), '{}')
      from public.meetings m
     where m.deleted_at is null and m.classification = 'rahasia'
       and public.is_eligible_manager(p_user, m.org_node_id)
       and exists (select 1 from public.meeting_managers mm where mm.meeting_id = m.id and mm.user_id = p_user)
       and not exists (select 1 from public.meeting_managers mm
                        where mm.meeting_id = m.id and mm.user_id <> p_user
                          and public.is_eligible_manager(mm.user_id, m.org_node_id))
     order by m.id;
end;
$$;

-- p_replacements: [{"meeting_id": ..., "user_id": ...}], tepat satu untuk setiap rapat dari daftar di atas, tidak lebih.
create function public.admin_deactivate_with_replacement(p_user uuid, p_replacements jsonb)
returns void
language plpgsql
volatile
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

    -- Pengalihan: pengganti ditetapkan, lalu pemegang lama dicabut (diaktifkan lagi tidak mengembalikan wewenang ini).
    insert into public.meeting_managers (meeting_id, user_id, assigned_by) values (v_m.id, v_new, v_uid)
    on conflict (meeting_id, user_id) do nothing;
    delete from public.meeting_managers mm where mm.meeting_id = v_m.id and mm.user_id = p_user;

    perform public.notify_meeting(v_m.id, array[v_new], 'undangan', 'Anda ditetapkan sebagai penanggung jawab rapat "' || v_m.title || '".');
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

revoke all on function public.admin_responsibility_blockers(uuid) from public, anon;
revoke all on function public.admin_deactivate_with_replacement(uuid, jsonb) from public, anon;
grant execute on function public.admin_responsibility_blockers(uuid) to authenticated;
grant execute on function public.admin_deactivate_with_replacement(uuid, jsonb) to authenticated;

do $report$
declare r record;
begin
  for r in select m.id from public.meetings m
            where m.deleted_at is null and m.classification = 'rahasia' and not public.has_eligible_manager(m.id, m.org_node_id)
  loop
    raise notice 'Rapat Rahasia % belum memiliki penanggung jawab yang sah.', r.id;
  end loop;
end
$report$;

commit;

-- =====================================================================
-- ROLLBACK MANUAL (hanya bila diminta):
--   drop trigger meeting_managers_keep_one on public.meeting_managers;
--   drop trigger meetings_keep_manager on public.meetings;
--   drop trigger profiles_keep_meeting_manager on public.profiles;
--   drop trigger assignments_keep_meeting_manager on public.user_assignments;
--   drop trigger org_nodes_keep_meeting_manager on public.org_nodes;
--   drop function public.meeting_managers_keep_one(), public.meetings_keep_manager(), public.profiles_keep_meeting_manager(),
--     public.assignments_keep_meeting_manager(), public.org_nodes_keep_meeting_manager(), public.assert_confidential_meetings_managed(uuid[]),
--     public.admin_responsibility_blockers(uuid), public.admin_deactivate_with_replacement(uuid, jsonb), public.lock_meeting_responsibility();
-- =====================================================================
