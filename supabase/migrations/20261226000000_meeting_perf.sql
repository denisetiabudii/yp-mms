-- =====================================================================
-- Kinerja pembacaan rapat (tanpa mengubah hak akses maupun hasil).
--
--   1. visible_people(ids): versi lama memeriksa hak lihat SETIAP rapat untuk SETIAP orang (jumlah orang x jumlah rapat
--      pemeriksaan can_view_meeting, tumbuh kuadratik; terukur 0,7-1,5 detik per panggilan pada 11 orang dan 34 rapat).
--      Versi ini menghitung daftar rapat yang boleh dilihat SEKALI, lalu mencocokkan orangnya. Hasil dan urutan sama.
--   2. can_manage_meetings(ids): versi massal can_manage_meeting, agar daftar (mis. halaman Peserta) bertanya sekali,
--      bukan sekali per rapat. Memakai can_manage_meeting yang sama, jadi aturannya tidak bercabang.
--
-- Keduanya SECURITY DEFINER dengan pemeriksaan sesi yang sama seperti fungsi aslinya.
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

  -- Tanpa orang yang ditanyakan (mis. pemeriksaan ketersediaan modul): tidak ada yang perlu dihitung.
  if coalesce(cardinality(p_ids), 0) = 0 then
    return;
  end if;

  return query
    with vm as materialized (
      select m.id as meeting_id, m.leader_id, m.notetaker_id, m.moderator_id
        from public.meetings m
       where public.can_view_meeting(m.id)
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

create or replace function public.can_manage_meetings(p_ids uuid[])
returns setof uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_session_valid() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_ids), 0) > 1000 then
    raise exception 'Terlalu banyak rapat dalam satu permintaan.' using errcode = '22023';
  end if;

  return query
    select m.id
      from public.meetings m
     where m.id = any (coalesce(p_ids, '{}'))
       and public.can_manage_meeting(m.id);
end;
$$;

revoke all on function public.can_manage_meetings(uuid[]) from public, anon;
grant execute on function public.can_manage_meetings(uuid[]) to authenticated;

commit;

-- =====================================================================
-- ROLLBACK (manual): kembalikan visible_people ke definisi di 20261118000000_meeting_directory.sql, lalu
--   begin; drop function public.can_manage_meetings(uuid[]); commit;
-- =====================================================================
