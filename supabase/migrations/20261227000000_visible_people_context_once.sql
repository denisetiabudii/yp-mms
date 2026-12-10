-- =====================================================================
-- Kinerja visible_people, lanjutan 20261226000000 (tanpa mengubah hak akses maupun hasil).
--
-- Terukur setelah 20261226000000: tetap sekitar 1 detik, sedangkan daftar kosong 134 ms. Penyebabnya can_view_meeting(id)
-- menghitung ulang identitas, role, unit, dan cakupan organisasi pada SETIAP rapat. Versi ini menghitung konteks itu SEKALI
-- (pola yang sama dengan kebijakan RLS meetings_select) lalu memakai can_view_meeting_ctx; predikatnya identik dengan
-- can_view_meeting.
-- =====================================================================

begin;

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
               (select public.my_unit_node_ids()), (select array(select public.my_org_scope())))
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

commit;

-- =====================================================================
-- ROLLBACK (manual): jalankan kembali definisi visible_people dari 20261226000000_meeting_perf.sql.
-- =====================================================================
