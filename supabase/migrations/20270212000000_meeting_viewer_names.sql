-- =====================================================================
-- Nama orang di sebuah rapat terbaca oleh yang boleh melihat rapat itu (2026-12-15). Rapat Dibagikan untuk Super Admin Unit menampilkan "—" pada
-- pimpinan, notulis, peserta, dan pemberi akses, karena tabel profil hanya terbaca dalam cakupan unitnya. Fungsi ini hanya mengembalikan NAMA orang yang
-- terlibat pada rapat itu (pimpinan, notulis, moderator, pembuat, peserta, penanggung jawab, dan pemberi izin akses) kepada siapa pun yang boleh melihat
-- rapat itu (can_view_meeting). Tidak ada email atau data lain.
-- Prasyarat: 20270210000000.
-- =====================================================================

begin;

create function public.meeting_viewer_names(p_meeting uuid)
returns table (user_id uuid, full_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.full_name
    from public.profiles p
   where public.can_view_meeting(p_meeting)
     and (
       exists (select 1 from public.meetings m where m.id = p_meeting and p.id in (m.leader_id, m.notetaker_id, m.moderator_id, m.created_by))
       or exists (select 1 from public.meeting_participants mp where mp.meeting_id = p_meeting and mp.user_id = p.id)
       or exists (select 1 from public.meeting_managers mm where mm.meeting_id = p_meeting and mm.user_id = p.id)
       or exists (select 1 from public.meeting_access a where a.meeting_id = p_meeting and a.granted_by = p.id)
     );
$$;

revoke all on function public.meeting_viewer_names(uuid) from public, anon;
grant execute on function public.meeting_viewer_names(uuid) to authenticated;

commit;

-- =====================================================================
-- ROLLBACK (manual): drop function public.meeting_viewer_names(uuid);
-- =====================================================================
