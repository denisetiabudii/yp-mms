-- Menulis notulen mensyaratkan kehadiran tercatat (2026-12-17, keputusan pemilik: "harus tercatat hadir").
--   * Notulis yang ditunjuk kini harus tercatat "Hadir", "Online", atau "Terlambat" (sebelumnya cukup tidak tercatat absen).
--   * Notulen Rahasia: pengecualian baca untuk notulis yang belum diabsen dihapus, karena ia juga belum dapat menulis.
--   * Lampiran rapat tidak diperketat: notulis tetap dapat mengunggah bahan sebelum kehadiran diisi.
-- Notulis dapat mengisi kehadirannya sendiri di detail rapat (meeting_set_attendance).
-- Prasyarat: 20270220000000.

create or replace function public.can_write_minute(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select public.can_view_meeting(m.id)
       and exists (select 1 from public.meeting_participants mp
                    where mp.meeting_id = m.id and mp.user_id = (select auth.uid()) and mp.attendance_status in ('Hadir', 'Online', 'Terlambat'))
       and (
         coalesce(m.notetaker_id = (select auth.uid()), false)
         or (m.classification = 'umum'
             and exists (select 1 from public.user_assignments a join public.positions p on p.id = a.position_id
                          where a.user_id = (select auth.uid()) and lower(btrim(p.name)) = 'notulis'))
       )
      from public.meetings m
     where m.id = p_meeting
  ), false);
$$;

create or replace function public.can_view_minute(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.can_view_meeting(p_meeting)
     and exists (
       select 1 from public.meetings m
        where m.id = p_meeting
          and (
            m.classification <> 'rahasia'
            or public.my_role() = 'ceo'
            or m.leader_id = (select auth.uid())
            or (select auth.uid()) = any (m.former_leader_ids)
            or exists (select 1 from public.meeting_participants mp
                        where mp.meeting_id = m.id and mp.user_id = (select auth.uid()) and mp.attendance_status in ('Hadir', 'Online', 'Terlambat'))
            or exists (select 1 from public.meeting_access ma where ma.meeting_id = m.id and ma.user_id = (select auth.uid()))
            or exists (select 1 from public.temp_access ta
                        where ta.meeting_id = m.id and ta.requester_id = (select auth.uid()) and ta.status = 'approved' and ta.expires_at > now())
          )
     );
$$;

create or replace function public.attachment_can_add(p_kind text, p_target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_kind
    when 'meeting' then coalesce((
      select (public.can_write_minute(m.id)
              -- Bahan rapat diunggah notulis sebelum kehadiran diisi.
              or (m.notetaker_id = (select auth.uid()) and not public.attendance_absent(m.id, m.notetaker_id)))
             and m.deleted_at is null and m.status <> 'dibatalkan'
             and not exists (select 1 from public.meeting_minutes mm where mm.meeting_id = m.id and mm.status in ('menunggu_review', 'disetujui'))
        from public.meetings m where m.id = p_target and public.is_workflow_user()), false)
    when 'action' then coalesce((
      select (a.pic_id = (select auth.uid()) or public.can_manage_action(a.id))
             and a.status not in ('selesai', 'dibatalkan')
        from public.action_items a where a.id = p_target and public.is_workflow_user()), false)
    else false end;
$$;

-- ROLLBACK (manual): jalankan ulang can_write_minute dan attachment_can_add dari 20270220000000 serta can_view_minute dari 20270218000000.
