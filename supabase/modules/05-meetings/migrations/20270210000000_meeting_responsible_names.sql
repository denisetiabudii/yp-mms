-- =====================================================================
-- Penanggung jawab rapat terlihat oleh semua yang boleh melihat rapat (2026-12-15). Daftar penanggung jawab (meeting_managers) hanya terbaca oleh
-- pengelola, sehingga peserta dan pihak lain tidak tahu siapa yang bertanggung jawab atas rapat. Fungsi ini hanya mengembalikan NAMA penanggung jawab
-- yang masih layak (utama lebih dulu) kepada siapa pun yang boleh melihat rapat itu. Hak mengelola tidak berubah.
-- Prasyarat: 20261129000000 (penanggung jawab rapat).
-- =====================================================================

begin;

create function public.meeting_responsible_names(p_meeting uuid)
returns table (full_name text, is_primary boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select p.full_name, mm.is_primary
    from public.meeting_managers mm
    join public.meetings m on m.id = mm.meeting_id
    join public.profiles p on p.id = mm.user_id
   where mm.meeting_id = p_meeting
     and p.is_active
     and public.is_eligible_manager(mm.user_id, m.org_node_id)
     and public.can_view_meeting(p_meeting)
   order by mm.is_primary desc, p.full_name;
$$;

revoke all on function public.meeting_responsible_names(uuid) from public, anon;
grant execute on function public.meeting_responsible_names(uuid) to authenticated;

commit;

-- =====================================================================
-- ROLLBACK (manual): drop function public.meeting_responsible_names(uuid);
-- =====================================================================
