-- =====================================================================
-- Performa (pengukuran 2026-12-13): dua pemeriksaan hak dihitung ulang untuk SETIAP baris.
--  * meeting_managers: kebijakan baris memanggil dua fungsi per baris (~0,3 detik untuk 40 baris).
--  * action_visible_people(): can_view_action/can_view_meeting per tugas dan per catatan (~0,4 detik), dimuat di banyak halaman.
-- Konteks pengguna kini dihitung SEKALI per panggilan. Aturan hak aksesnya TIDAK berubah (diuji identik sebelum dan sesudah).
-- =====================================================================

begin;

-- Rapat yang daftar penanggung jawabnya boleh dibaca: yang dipimpin, atau yang dikelola (padanan is_meeting_leader atau can_manage_access).
create function public.my_managed_meeting_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.id
    from public.meetings m
   where (select public.is_session_valid())
     and m.deleted_at is null
     and (m.leader_id = (select auth.uid())
          or (m.id in (select mm.meeting_id from public.meeting_managers mm where mm.user_id = (select auth.uid()))
              and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active and p.role in ('direktur_unit', 'manager', 'kepala_divisi'))
              and m.org_node_id in (select public.user_role_scope((select auth.uid()), array['direktur_unit', 'manager', 'kepala_divisi']))));
$$;

revoke all on function public.my_managed_meeting_ids() from public, anon;
grant execute on function public.my_managed_meeting_ids() to authenticated;

alter policy "meeting_managers_select" on public.meeting_managers
  using (meeting_id in (select public.my_managed_meeting_ids())
         or (user_id = (select auth.uid()) and (select public.is_session_valid())));

create or replace function public.action_visible_people()
returns table (id uuid, full_name text, position_label text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := (select auth.uid());
  v_wf       boolean;
  v_role     text;
  v_units    uuid[];
  v_scope    uuid[];
  v_people   uuid[] := '{}';
  v_meetings uuid[];
begin
  if not public.is_session_valid() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  v_wf    := public.is_workflow_user();
  v_role  := public.my_role()::text;
  v_units := array(select public.my_org_scope());
  v_scope := array(select public.my_role_scope(array['ceo', 'direktur_unit', 'manager', 'kepala_divisi']));
  if v_role in ('ceo', 'direktur_unit') then
    v_people := coalesce(public.my_scope_people(), '{}');
  end if;

  -- Padanan can_view_meeting, dihitung sekali untuk semua rapat.
  v_meetings := array(
    select m.id from public.meetings m
     where public.can_view_meeting_ctx(m, v_uid, v_wf, v_role, v_units, v_scope)
        or (m.deleted_at is null and public.is_any_super_admin()
            and exists (select 1 from public.meeting_access ma where ma.meeting_id = m.id and ma.user_id = v_uid)));

  return query
    with visible as (
      select a.* from public.action_items a
       where v_wf
         and (a.pic_id = v_uid or a.verifier_id = v_uid or a.created_by = v_uid
              or a.id in (select s.action_id from public.action_supporters s where s.user_id = v_uid)
              or a.meeting_id = any (v_meetings)
              or (a.meeting_id is null and v_role in ('ceo', 'direktur_unit') and a.pic_id = any (v_people)))
    ),
    ids as (
      select v.pic_id as uid from visible v
      union select v.verifier_id from visible v
      union select s.user_id from public.action_supporters s join visible v on v.id = s.action_id
      union select u.actor_id from public.action_updates u join visible v on v.id = u.action_id
      union select n.created_by from public.action_notes n where n.meeting_id = any (v_meetings)
    )
    select p.id, p.full_name, public.person_position_label(p.id)
      from public.profiles p join ids on ids.uid = p.id
     order by p.full_name, p.id;
end;
$$;

commit;

-- =====================================================================
-- ROLLBACK (manual): jalankan ulang action_visible_people (20261202000000) dan kebijakan "meeting_managers_select" (20261129000000),
--   lalu drop function public.my_managed_meeting_ids().
-- =====================================================================
