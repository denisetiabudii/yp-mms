-- Batas unit juga berlaku untuk akun admin (2026-12-17, keputusan pemilik): pada rapat Unit A, Super Admin Unit B tidak dapat diberi izin akses.
-- Super Admin yang cakupannya sama, di atas, atau di bawah unit penyelenggara tetap dapat; Super Admin Grup selalu dapat.
-- Izin yang sudah terlanjur diberikan tidak dicabut. Prasyarat: 20270221000000.

create or replace function public.admin_covers_meeting_node(p_user uuid, p_node uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (select 1 from public.admin_scopes s where s.user_id = p_user)
      or exists (select 1 from public.admin_scopes s
                  where s.user_id = p_user and (public.org_within(p_node, s.org_node_id) or public.org_within(s.org_node_id, p_node)));
$$;

revoke all on function public.admin_covers_meeting_node(uuid, uuid) from public, anon, authenticated;

create or replace function public.meeting_shareable_admins(p_meeting uuid)
returns table (id uuid, full_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.full_name
    from public.profiles p
    join public.meetings m on m.id = p_meeting
   where p.role = 'super_admin' and p.is_active
     and public.is_workflow_user() and public.can_manage_access(m.id)
     and public.admin_covers_meeting_node(p.id, m.org_node_id)
   order by p.full_name;
$$;

revoke all on function public.meeting_shareable_admins(uuid) from public, anon;
grant execute on function public.meeting_shareable_admins(uuid) to authenticated;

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

-- ROLLBACK (manual): jalankan ulang meeting_grant_access dari 20261228000000; hapus meeting_shareable_admins dan admin_covers_meeting_node.
