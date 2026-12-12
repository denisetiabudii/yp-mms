-- =====================================================================
-- Tahap E (rancangan 3.6 dan 3.7, keputusan pemilik 2026-12-12): anak tidak mengakses data induknya kecuali diberi izin, dan rapat memilih node
-- yang disertakan.
--  * Hak turun ke anak, tidak naik ke induk. Rapat Umum kini terlihat menurut CAKUPAN PENUGASAN (node penugasan dan turunannya), bukan seluruh unit:
--    staf departemen tidak lagi melihat rapat Umum milik unit (induknya) maupun departemen saudara, kecuali departemennya disertakan oleh rapat itu.
--  * meetings.scope_nodes: node turunan dari node pemilik rapat yang disertakan (rapat unit dapat memilih departemen dan divisinya; dan seterusnya).
--    Kosong = hanya node pemilik. Penyertaan tidak membuka rapat Rahasia (Rahasia tetap hanya untuk yang terlibat atau diberi izin).
--  * Rapat Internal memakai aturan yang sama untuk yang berwenang (cakupan role, turun ke anak) ditambah node yang disertakan.
-- =====================================================================

begin;

alter table public.meetings add column scope_nodes uuid[] not null default '{}';
create index meetings_scope_nodes_idx on public.meetings using gin (scope_nodes);
comment on column public.meetings.scope_nodes is 'Node turunan dari node pemilik rapat yang disertakan; kosong = hanya node pemilik.';

-- Penyertaan hanya node turunan sejati dari node pemilik rapat.
create function public.meetings_scope_nodes_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if cardinality(new.scope_nodes) > 0 and exists (
       select 1 from unnest(new.scope_nodes) s(id)
        where not exists (
          with recursive d as (select n.id from public.org_nodes n where n.parent_id = new.org_node_id union select n.id from public.org_nodes n join d on n.parent_id = d.id)
          select 1 from d where d.id = s.id)) then
    raise exception 'Cakupan rapat hanya boleh berisi node di bawah node pemilik rapat.' using errcode = '22023';
  end if;

  return new;
end;
$$;

revoke all on function public.meetings_scope_nodes_guard() from public, anon, authenticated;

create trigger meetings_scope_nodes_guard
  before insert or update of scope_nodes, org_node_id on public.meetings
  for each row execute function public.meetings_scope_nodes_guard();

-- Mengatur node yang disertakan (pengelola rapat). Rapat Rahasia tidak memakai cakupan node.
create function public.meeting_set_scope_nodes(p_meeting uuid, p_nodes uuid[])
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

revoke all on function public.meeting_set_scope_nodes(uuid, uuid[]) from public, anon;
grant execute on function public.meeting_set_scope_nodes(uuid, uuid[]) to authenticated;

create or replace function public.can_view_meeting_ctx(m public.meetings, p_uid uuid, p_wf boolean, p_role text, p_unit_nodes uuid[], p_scope uuid[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_wf, false) and m.deleted_at is null and (
       m.leader_id = p_uid
    or m.notetaker_id = p_uid
    or exists (select 1 from public.meeting_participants mp where mp.meeting_id = m.id and mp.user_id = p_uid)
    or exists (select 1 from public.meeting_access ma where ma.meeting_id = m.id and ma.user_id = p_uid)
    or exists (select 1 from public.temp_access ta where ta.meeting_id = m.id and ta.requester_id = p_uid and ta.status = 'approved' and ta.expires_at > now())
    -- Hak turun ke anak, tidak naik ke induk: Umum terlihat oleh yang bertugas di node rapat atau di node induknya (penugasan di atasnya; cakupan menurun),
    -- atau di node yang disertakan rapat (scope_nodes). Anak tidak melihat rapat milik induknya kecuali disertakan.
    or (m.classification = 'umum' and (m.org_node_id = any (p_unit_nodes) or m.scope_nodes && p_unit_nodes))
    or (m.classification = 'internal' and p_role in ('ceo', 'direktur_unit', 'manager', 'kepala_divisi') and (m.org_node_id = any (p_scope) or m.scope_nodes && p_scope))
    -- Penanggung jawab rapat (setara can_manage_access; validasi sesi sudah tercakup p_wf).
    or exists (select 1 from public.meeting_managers mm where mm.meeting_id = m.id and mm.user_id = p_uid and public.is_eligible_manager(mm.user_id, m.org_node_id))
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
             array(select public.my_org_scope()), array(select public.my_role_scope(array['ceo', 'direktur_unit', 'manager', 'kepala_divisi'])))
        or (m.deleted_at is null and public.is_any_super_admin()
            and exists (select 1 from public.meeting_access ma where ma.meeting_id = m.id and ma.user_id = (select auth.uid())))
      from public.meetings m
     where m.id = p_meeting
  ), false);
$$;

alter policy "meetings_select" on public.meetings
  using (public.can_view_meeting_ctx(meetings, (select auth.uid()), (select public.is_workflow_user()), (select public.my_role()::text),
                                     (select array(select public.my_org_scope())), (select array(select public.my_role_scope(array['ceo', 'direktur_unit', 'manager', 'kepala_divisi']))))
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
               (select array(select public.my_org_scope())), (select array(select public.my_role_scope(array['ceo', 'direktur_unit', 'manager', 'kepala_divisi']))))
          or (m.deleted_at is null and (select public.is_any_super_admin())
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

commit;

-- =====================================================================
-- ROLLBACK (manual): jalankan ulang can_view_meeting_ctx dari 20261221000000_scalable_visibility.sql, can_view_meeting, kebijakan meetings_select, dan
--   visible_people dari 20270107000000_scoped_super_admin.sql; lalu begin; drop trigger meetings_scope_nodes_guard on public.meetings;
--   drop function public.meeting_set_scope_nodes(uuid, uuid[]), public.meetings_scope_nodes_guard(); drop index public.meetings_scope_nodes_idx;
--   alter table public.meetings drop column scope_nodes; commit;
-- =====================================================================
