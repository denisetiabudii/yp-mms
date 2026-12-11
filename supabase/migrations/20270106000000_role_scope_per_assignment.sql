-- =====================================================================
-- Tahap B2: cakupan hak menurut jabatan masing-masing penugasan (rancangan docs/production/DESIGN_POSITIONS_PER_NODE_AND_SCOPED_ADMIN.md 3.2,
-- keputusan pemilik 2026-12-11). Seseorang yang menjadi Manager di departemen A dan Staff di departemen B hanya berhak Manager di A (dan turunannya).
-- Hak yang bergantung pada role (melihat rapat Internal, membuat rapat, menjadi penanggung jawab, menugaskan langsung) memakai cakupan dari
-- penugasan yang jabatannya memberi role itu, bukan lagi gabungan semua penugasan dengan role tertinggi.
-- Akun yang rolenya belum selaras dengan jabatannya (data lama, lihat admin_assignment_mismatches) tetap diperlakukan seperti sebelumnya: seluruh penugasannya
-- memakai role akun. Begitu diselaraskan (admin_realign_account_roles), hak mengikuti jabatan per penugasan. Cakupan Umum (unit) tidak berubah.
-- =====================================================================

begin;

-- Role setiap penugasan seorang pengguna: role jabatannya bila role akun sudah selaras dengan jabatan; bila belum, role akun (perilaku lama).
create function public.user_assignment_roles(p_user uuid)
returns table (org_node_id uuid, role public.app_role)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select pr.id, pr.role, public.derived_account_role(pr.id) as derived from public.profiles pr where pr.id = p_user
  )
  select ua.org_node_id,
         case when me.derived is null or me.derived = me.role or (me.role in ('notulis', 'pimpinan_rapat') and me.derived = 'staff')
              then coalesce(np.app_role, me.role)
              else me.role
         end
    from public.user_assignments ua
    cross join me
    left join public.node_positions np on np.org_node_id = ua.org_node_id and np.position_id = ua.position_id
   where ua.user_id = p_user;
$$;

revoke all on function public.user_assignment_roles(uuid) from public, anon, authenticated;

-- Node dan turunannya dari penugasan yang rolenya termasuk p_roles.
create function public.user_role_scope(p_user uuid, p_roles text[])
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  with recursive scope as (
    select r.org_node_id as id from public.user_assignment_roles(p_user) r where r.role::text = any (p_roles)
    union
    select n.id from public.org_nodes n join scope s on n.parent_id = s.id
  )
  select id from scope;
$$;

revoke all on function public.user_role_scope(uuid, text[]) from public, anon, authenticated;

create function public.my_role_scope(p_roles text[])
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s from public.user_role_scope((select auth.uid()), p_roles) as s where public.is_session_valid();
$$;

revoke all on function public.my_role_scope(text[]) from public, anon;
grant execute on function public.my_role_scope(text[]) to authenticated;

-- Penanggung jawab yang layak: role pengelola pada penugasan yang cakupannya meliputi node rapat.
create or replace function public.is_eligible_manager(p_user uuid, p_node uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
           select 1 from public.profiles p
            where p.id = p_user and p.is_active and p.role in ('direktur_unit', 'manager', 'kepala_divisi')
         )
     and p_node in (select public.user_role_scope(p_user, array['direktur_unit', 'manager', 'kepala_divisi']));
$$;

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
    and p_node in (select public.my_role_scope(array['direktur_unit', 'manager', 'kepala_divisi']))
    and exists (select 1 from public.org_nodes n where n.id = p_node and n.is_active and n.kind <> 'grup'),
    false
  );
$$;

create or replace function public.can_view_meeting(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select public.can_view_meeting_ctx(
             m, (select auth.uid()), public.is_workflow_user(), public.my_role()::text,
             public.my_unit_node_ids(), array(select public.my_role_scope(array['ceo', 'direktur_unit', 'manager', 'kepala_divisi'])))
        or (m.deleted_at is null and public.is_super_admin()
            and exists (select 1 from public.meeting_access ma where ma.meeting_id = m.id and ma.user_id = (select auth.uid())))
      from public.meetings m
     where m.id = p_meeting
  ), false);
$$;

alter policy "meetings_select" on public.meetings
  using (public.can_view_meeting_ctx(meetings, (select auth.uid()), (select public.is_workflow_user()), (select public.my_role()::text),
                                     (select public.my_unit_node_ids()), (select array(select public.my_role_scope(array['ceo', 'direktur_unit', 'manager', 'kepala_divisi']))))
         or (deleted_at is null and (select public.is_super_admin_reader())
             and exists (select 1 from public.meeting_access ma where ma.meeting_id = meetings.id and ma.user_id = (select auth.uid()))));

create or replace function public.visible_people(p_ids uuid[])
returns table (id uuid, full_name text, position_label text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_session_valid() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  if coalesce(cardinality(p_ids), 0) = 0 then
    return;
  end if;

  return query
    with vm as materialized (
      select m.id as meeting_id, m.leader_id, m.notetaker_id, m.moderator_id
        from public.meetings m
       where public.can_view_meeting_ctx(
               m, (select auth.uid()), (select public.is_workflow_user()), (select public.my_role()::text),
               (select public.my_unit_node_ids()), (select array(select public.my_role_scope(array['ceo', 'direktur_unit', 'manager', 'kepala_divisi']))))
          or (m.deleted_at is null and (select public.is_super_admin())
              and exists (select 1 from public.meeting_access ma where ma.meeting_id = m.id and ma.user_id = (select auth.uid())))
    ),
    linked as (
      select v.leader_id as uid from vm v
      union select v.notetaker_id from vm v
      union select v.moderator_id from vm v
      union select mp.user_id from public.meeting_participants mp join vm v on v.meeting_id = mp.meeting_id
      union select ag.owner_id from public.meeting_agendas ag join vm v on v.meeting_id = ag.meeting_id
    )
    select p.id, p.full_name, public.person_position_label(p.id)
      from public.profiles p
     where p.id = any (p_ids)
       and p.id in (select l.uid from linked l where l.uid is not null)
     order by p.full_name, p.id;
end;
$$;

create or replace function public.my_scope_people()
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array(select distinct ua.user_id from public.user_assignments ua where ua.org_node_id in (select public.my_role_scope(array['ceo', 'direktur_unit']))), '{}');
$$;

create or replace function public.in_my_scope(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.user_assignments ua
                  where ua.user_id = p_user and ua.org_node_id in (select public.my_role_scope(array['ceo', 'direktur_unit'])));
$$;

commit;

-- =====================================================================
-- ROLLBACK (manual): jalankan ulang is_eligible_manager dari 20261129000000_meeting_managers.sql, can_create_meeting_at dari
--   20261117000000_meeting_mutations.sql, can_view_meeting + kebijakan meetings_select dari 20261223000000_prd_business_rules.sql, visible_people dari
--   20261227000000_visible_people_context_once.sql, my_scope_people dari 20261222000000_scalable_action_visibility.sql, in_my_scope dari
--   20261206000000_authority_boundaries.sql; lalu begin; drop function public.my_role_scope(text[]), public.user_role_scope(uuid, text[]),
--   public.user_assignment_roles(uuid); commit;
-- =====================================================================
