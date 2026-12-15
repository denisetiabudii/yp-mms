-- =====================================================================
-- Semua tingkat di atas rapat tahu (2026-12-15). Rapat wajib menyertakan paling sedikit tiga pengguna (semua bila kurang) dari SETIAP tingkat di
-- atas node pemilik rapat, sampai grup teratas: rapat divisi mewajibkan departemen, unit, dan grup; rapat unit mewajibkan grup. Dipilih sendiri
-- oleh pembuat rapat. Tingkat yang setara atau di bawah, dan orang di luar cakupan rapat, tidak perlu tahu. Berlaku untuk semua klasifikasi.
-- Sebelumnya hanya induk langsung (20270114000000). Peserta dari semua tingkat di atas boleh dipilih (batas lingkup 20270204000000).
-- CEO tidak masuk pilihan wajib: ia sudah otomatis melihat semua rapat (20270209000000). Rapat lama tidak diubah; aturan berlaku saat rapat dibuat atau
-- diubah. Tingkat tanpa pengguna aktif (selain CEO dan Super Admin) tidak mewajibkan apa pun.
-- Prasyarat: 20270114000000, 20270204000000.
-- =====================================================================

begin;

-- Semua node di atas p_node, dari induk langsung sampai grup teratas (depth 1 = induk langsung).
create function public.meeting_ancestor_nodes(p_node uuid)
returns table (node_id uuid, depth integer)
language sql
stable
security definer
set search_path = ''
as $$
  with recursive up as (
    select n.parent_id as id, 1 as depth from public.org_nodes n where n.id = p_node and n.parent_id is not null
    union all
    select n.parent_id, up.depth + 1 from public.org_nodes n join up on n.id = up.id where n.parent_id is not null
  )
  select up.id, up.depth from up;
$$;

revoke all on function public.meeting_ancestor_nodes(uuid) from public, anon;
grant execute on function public.meeting_ancestor_nodes(uuid) to authenticated;

-- Akun aktif (bukan Super Admin, bukan CEO) yang bertugas langsung di node p_node.
create function public.meeting_node_users(p_node uuid)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array(
    select distinct ua.user_id
      from public.user_assignments ua
      join public.profiles pr on pr.id = ua.user_id and pr.is_active and pr.role not in ('super_admin', 'ceo')
     where ua.org_node_id = p_node
  ), '{}');
$$;

revoke all on function public.meeting_node_users(uuid) from public, anon;
grant execute on function public.meeting_node_users(uuid) to authenticated;

-- Induk langsung, tanpa CEO (padanan lama parent_node_users dengan aturan yang sama dengan meeting_node_users).
create or replace function public.parent_node_users(p_node uuid)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select public.meeting_node_users((select n.parent_id from public.org_nodes n where n.id = p_node));
$$;

-- Akun CEO aktif, supaya formulir rapat tidak menampilkan mereka di daftar wajib (mereka sudah melihat semua rapat). Hanya untuk yang boleh membuat rapat.
create function public.meeting_ceo_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id from public.profiles p
   where p.is_active and p.role = 'ceo' and public.is_session_valid() and public.is_workflow_user();
$$;

revoke all on function public.meeting_ceo_ids() from public, anon;
grant execute on function public.meeting_ceo_ids() to authenticated;

-- Satu baris per tingkat di atas rapat yang punya pengguna aktif, dari induk langsung ke atas.
create or replace function public.meeting_parent_quorum(p_meeting uuid)
returns table (parent_name text, required integer, included integer)
language sql
stable
security definer
set search_path = ''
as $$
  with m as (
    select mt.id, mt.org_node_id, mt.leader_id, mt.notetaker_id, mt.moderator_id
      from public.meetings mt
     where mt.id = p_meeting and mt.deleted_at is null and mt.status = 'dijadwalkan'
  ), lv as (
    select a.node_id, a.depth, public.meeting_node_users(a.node_id) as users, m.*
      from m cross join lateral public.meeting_ancestor_nodes(m.org_node_id) a
  )
  select (select n.name from public.org_nodes n where n.id = lv.node_id),
         least(3, cardinality(lv.users)),
         (select count(distinct u) from unnest(lv.users) u
           where u in (lv.leader_id, lv.notetaker_id, lv.moderator_id)
              or exists (select 1 from public.meeting_participants mp where mp.meeting_id = lv.id and mp.user_id = u))::integer
    from lv
   where cardinality(lv.users) > 0
   order by lv.depth;
$$;

create or replace function public.meetings_parent_quorum_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  q    record;
begin
  if tg_table_name = 'meetings' then
    v_id := new.id;
  elsif tg_op = 'DELETE' then
    v_id := old.meeting_id;
  else
    v_id := new.meeting_id;
  end if;

  for q in select * from public.meeting_parent_quorum(v_id) loop
    if q.required is not null and q.included < q.required then
      raise exception 'Rapat ini wajib menyertakan minimal % pengguna dari "%" (baru %). Tambahkan sebagai peserta.', q.required, q.parent_name, q.included using errcode = '22023';
    end if;
  end loop;

  return null;
end;
$$;

-- Peserta dari semua tingkat di atas boleh dipilih (kewajiban di atas), selain yang di node penyelenggara dan di bawahnya.
create or replace function public.meeting_participant_allowed(p_node uuid, p_user uuid)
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
           and (a.org_node_id in (select b.id from below b)
                or a.org_node_id in (select x.node_id from public.meeting_ancestor_nodes(p_node) x))
      );
$$;

commit;

-- =====================================================================
-- ROLLBACK (manual): kembalikan meeting_parent_quorum, meetings_parent_quorum_check (20270114000000) dan meeting_participant_allowed (20270204000000);
--   lalu drop function public.meeting_ceo_ids(), public.meeting_node_users(uuid), public.meeting_ancestor_nodes(uuid); kembalikan parent_node_users (20270114000000).
-- =====================================================================
