-- =====================================================================
-- Tahap F (rancangan 3.8, keputusan pemilik 2026-12-12): setiap rapat, apa pun klasifikasinya, wajib menyertakan paling sedikit tiga pengguna dari INDUK
-- node pemilik rapat, supaya induk tidak kehilangan otoritas (tidak naik hak, tetapi tidak ada rapat yang sepenuhnya di luar pandangan induknya).
--  * Induk = induk langsung node pemilik rapat (departemen -> unit; unit -> grup; divisi -> departemen). Rapat tingkat grup (tanpa induk) dikecualikan.
--  * "Pengguna dari induk" = akun aktif bukan Super Admin yang bertugas langsung di node induk. Yang disertakan = peserta, pimpinan, notulis, atau moderator.
--  * Bila induk punya kurang dari tiga pengguna aktif, yang wajib adalah SEMUA yang ada; bila tidak ada, tidak ada kewajiban.
--  * Hak mereka sebagai peserta: melihat (rapat Rahasia ikut terlihat oleh mereka karena mereka terlibat). Tidak ada hak ubah.
--  * Ditegakkan di akhir transaksi (pemicu kendala tertunda) pada rapat berstatus "dijadwalkan"; rapat yang sudah berjalan, selesai, atau dibatalkan tidak diperiksa.
--    Rapat lama tidak diubah; aturan berlaku saat rapat dibuat atau diubah (peserta, pimpinan, notulis, moderator, node).
-- =====================================================================

begin;

-- Akun aktif (bukan Super Admin) yang bertugas langsung di induk node p_node.
create function public.parent_node_users(p_node uuid)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array(
    select distinct ua.user_id
      from public.user_assignments ua
      join public.profiles pr on pr.id = ua.user_id and pr.is_active and pr.role <> 'super_admin'
     where ua.org_node_id = (select n.parent_id from public.org_nodes n where n.id = p_node)
  ), '{}');
$$;

revoke all on function public.parent_node_users(uuid) from public, anon;
grant execute on function public.parent_node_users(uuid) to authenticated;

-- Jumlah yang wajib dan yang sudah disertakan untuk sebuah rapat; tanpa baris bila tidak ada kewajiban (grup, tidak terjadwal, dihapus).
create function public.meeting_parent_quorum(p_meeting uuid)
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
  ), pu as (
    select m.id, public.parent_node_users(m.org_node_id) as users, m.leader_id, m.notetaker_id, m.moderator_id from m
  )
  select (select pn.name from public.org_nodes n join public.org_nodes pn on pn.id = n.parent_id where n.id = (select org_node_id from m)),
         least(3, cardinality(pu.users)),
         (select count(distinct u) from unnest(pu.users) u
           where u in (pu.leader_id, pu.notetaker_id, pu.moderator_id)
              or exists (select 1 from public.meeting_participants mp where mp.meeting_id = pu.id and mp.user_id = u))::integer
    from pu
   where cardinality(pu.users) > 0;
$$;

revoke all on function public.meeting_parent_quorum(uuid) from public, anon;
grant execute on function public.meeting_parent_quorum(uuid) to authenticated;

create function public.meetings_parent_quorum_check()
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

  select * into q from public.meeting_parent_quorum(v_id);

  if q.required is not null and q.included < q.required then
    raise exception 'Rapat ini wajib menyertakan minimal % pengguna dari "%" (baru %). Tambahkan sebagai peserta.', q.required, q.parent_name, q.included using errcode = '22023';
  end if;

  return null;
end;
$$;

revoke all on function public.meetings_parent_quorum_check() from public, anon, authenticated;

create constraint trigger meetings_parent_quorum
  after insert or update of org_node_id, leader_id, notetaker_id, moderator_id, status on public.meetings
  deferrable initially deferred
  for each row execute function public.meetings_parent_quorum_check();

create constraint trigger meeting_participants_parent_quorum
  after insert or delete on public.meeting_participants
  deferrable initially deferred
  for each row execute function public.meetings_parent_quorum_check();

commit;

-- =====================================================================
-- ROLLBACK (manual): begin; drop trigger meetings_parent_quorum on public.meetings; drop trigger meeting_participants_parent_quorum on public.meeting_participants;
--   drop function public.meetings_parent_quorum_check(), public.meeting_parent_quorum(uuid), public.parent_node_users(uuid); commit;
-- =====================================================================
