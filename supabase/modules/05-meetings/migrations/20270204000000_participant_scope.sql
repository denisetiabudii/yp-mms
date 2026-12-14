-- =====================================================================
-- Lingkup peserta rapat ditegakkan di database (2026-12-14). Peserta BARU pada rapat unit, departemen, atau divisi harus
-- bertugas di node penyelenggara atau di bawahnya, atau di tingkat tepat di atasnya (wajib diundang). Rapat tingkat grup
-- tidak dibatasi; rapat bersama unit lain diajukan ke tingkat grup (20270203000000).
-- Peserta yang sudah ada tidak diperiksa ulang, jadi rapat lama tetap bisa diubah.
-- Prasyarat: 20261117000000 (peserta rapat), 20270203000000.
-- =====================================================================

begin;

create function public.meeting_participant_allowed(p_node uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with recursive owner as (
    select n.id, n.parent_id, n.kind from public.org_nodes n where n.id = p_node
  ), below as (
    select o.id from owner o
    union all
    select n.id from public.org_nodes n join below b on n.parent_id = b.id
  )
  select coalesce((select o.kind = 'grup' from owner o), false)
      or exists (
        select 1 from public.user_assignments a
         where a.user_id = p_user
           and (a.org_node_id in (select b.id from below b) or a.org_node_id = (select o.parent_id from owner o))
      );
$$;

revoke all on function public.meeting_participant_allowed(uuid, uuid) from public, anon, authenticated;

create function public.meeting_participants_scope_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_node uuid;
  v_name text;
begin
  -- Tanpa sesi pengguna (pemeliharaan oleh pemilik database) tidak diperiksa.
  if (select auth.uid()) is null then
    return null;
  end if;

  select m.org_node_id into v_node from public.meetings m where m.id = new.meeting_id;

  if v_node is null or public.meeting_participant_allowed(v_node, new.user_id) then
    return null;
  end if;

  select p.full_name into v_name from public.profiles p where p.id = new.user_id;

  raise exception 'Peserta % berada di luar unit penyelenggara. Rapat bersama unit lain diajukan ke tingkat grup.', coalesce(v_name, 'tersebut')
    using errcode = '22023';
end;
$$;

revoke all on function public.meeting_participants_scope_check() from public, anon, authenticated;

-- AFTER INSERT: hanya baris yang benar-benar ditambahkan (bukan yang dilewati "on conflict" atau yang hanya diubah).
create trigger meeting_participants_scope
  after insert on public.meeting_participants
  for each row execute function public.meeting_participants_scope_check();

commit;

-- =====================================================================
-- ROLLBACK (manual): drop trigger meeting_participants_scope on public.meeting_participants;
--   drop function public.meeting_participants_scope_check(), public.meeting_participant_allowed(uuid, uuid);
-- =====================================================================
