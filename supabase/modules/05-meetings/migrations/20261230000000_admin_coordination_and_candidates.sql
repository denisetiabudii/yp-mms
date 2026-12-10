-- =====================================================================
-- Keputusan pemilik 2026-12-10:
--   * Rapat yang TIDAK punya penanggung jawab utama yang layak (nonaktif, ganti peran, pindah cakupan): Super Admin, setelah
--     berkoordinasi dengan pihak terkait, boleh menetapkan penanggung jawab utama baru dan memberi izin akses. Wewenang ini
--     hanya berlaku selama rapat dalam keadaan itu, wajib disertai catatan koordinasi, diaudit, dan TIDAK membuka judul
--     maupun isi rapat (hanya nomor, unit, waktu, klasifikasi).
--   * Daftar calon penanggung jawab hanya berisi yang memang layak.
-- =====================================================================

begin;

create function public.meeting_manager_candidates(p_meeting uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id
    from public.meetings m
    join public.profiles p on public.is_eligible_manager(p.id, m.org_node_id)
   where m.id = p_meeting and public.can_manage_access(m.id)
     and not exists (select 1 from public.meeting_managers mm where mm.meeting_id = m.id and mm.user_id = p.id);
$$;

create function public.admin_orphaned_meetings()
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
           (select c.full_name from public.profiles c where c.id = m.created_by),
           p.full_name, public.person_position_label(p.id),
           case when p.id is null then 'belum ada penanggung jawab'
                when not p.is_active then 'akun nonaktif'
                when p.role not in ('direktur_unit', 'manager', 'kepala_divisi') then 'tidak lagi berperan pengelola'
                else 'cakupannya tidak lagi meliputi rapat' end
      from public.meetings m
      join public.org_nodes n on n.id = m.org_node_id
      left join public.meeting_managers mm on mm.meeting_id = m.id and mm.is_primary
      left join public.profiles p on p.id = mm.user_id
     where m.deleted_at is null and m.status <> 'dibatalkan' and not public.has_primary_manager(m.id, m.org_node_id)
     order by m.starts_at desc
     limit 200;
end;
$$;

create function public.admin_orphan_candidates(p_meeting uuid)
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
   where m.id = p_meeting and m.deleted_at is null and not public.has_primary_manager(m.id, m.org_node_id);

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

create function public.admin_set_meeting_primary(p_meeting uuid, p_user uuid, p_note text)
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
  if public.has_primary_manager(v_m.id, v_m.org_node_id) then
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

create function public.admin_grant_meeting_access(p_meeting uuid, p_user uuid, p_can_edit boolean, p_note text)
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
  if public.has_primary_manager(v_m.id, v_m.org_node_id) then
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

revoke all on function public.meeting_manager_candidates(uuid), public.admin_orphaned_meetings(), public.admin_orphan_candidates(uuid),
  public.admin_set_meeting_primary(uuid, uuid, text), public.admin_grant_meeting_access(uuid, uuid, boolean, text) from public, anon;
grant execute on function public.meeting_manager_candidates(uuid), public.admin_orphaned_meetings(), public.admin_orphan_candidates(uuid),
  public.admin_set_meeting_primary(uuid, uuid, text), public.admin_grant_meeting_access(uuid, uuid, boolean, text) to authenticated;

commit;

-- =====================================================================
-- ROLLBACK (manual): drop kelima fungsi di atas.
-- =====================================================================
