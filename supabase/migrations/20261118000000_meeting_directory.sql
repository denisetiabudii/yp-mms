-- =====================================================================
-- YP-MMS — Phase 2 / modul 1: direktori orang untuk formulir dan pembaca rapat
-- Prasyarat: 20261116000000_meeting_core_schema.sql dan 20261117000000_meeting_mutations.sql.
-- STATUS: DISIAPKAN LOKAL, BELUM DITERAPKAN. Diuji pada PGlite (tests/db/meeting-directory.test.ts).
--
-- Masalah yang dipecahkan: profiles hanya terbaca oleh pemiliknya (dan Super Admin), jadi formulir tidak dapat
-- memilih orang dan pembaca rapat tidak dapat menampilkan nama pimpinan/peserta. Dua fungsi sempit di bawah ini
-- membuka HANYA yang dibutuhkan, tanpa melonggarkan RLS profiles:
--   * assignable_people(): untuk pengelola rapat memilih pimpinan/notulis/moderator/peserta (nama dan jabatan saja).
--   * visible_people(ids): nama dan jabatan orang yang terlibat pada rapat yang BOLEH dilihat pemanggil.
--
-- Tidak diselesaikan: PD-10 (batas unit). assignable_people() mengembalikan semua pengguna aktif, tanpa batas unit;
-- siapa yang boleh melihat daftar itu (MW-5) adalah keputusan terbuka; interim = peran pengelola rapat.
-- Yang dikembalikan hanya id, nama lengkap, dan label jabatan (tanpa email, NOID, peran akun, atau status sesi).
-- =====================================================================

begin;

-- Label jabatan: jabatan + nama node (kecuali grup) dari penugasan pertama, mis. "Manager Program".
create or replace function public.person_position_label(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select btrim(pos.name || case when n.kind <> 'grup' then ' ' || n.name else '' end)
      from public.user_assignments ua
      join public.positions pos on pos.id = ua.position_id
      join public.org_nodes n on n.id = ua.org_node_id
     where ua.user_id = p_user
     order by ua.created_at, ua.id
     limit 1
  ), '');
$$;

-- Pengelola rapat (INTERIM, sama dengan can_create_meeting_at) memilih orang. Tanpa batas unit (PD-10 terbuka).
create or replace function public.assignable_people()
returns table (id uuid, full_name text, position_label text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (public.is_session_valid() and public.my_role() in ('direktur_unit', 'manager', 'kepala_divisi')) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  return query
    select p.id, p.full_name, public.person_position_label(p.id)
      from public.profiles p
     where p.is_active
     order by p.full_name, p.id;
end;
$$;

-- Nama dan jabatan orang yang terlibat pada rapat yang boleh dilihat pemanggil. Id yang tidak terlibat pada rapat
-- terlihat (atau tidak ada) tidak dikembalikan sama sekali: pemanggil tidak dapat memakainya untuk menelusuri pengguna.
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

  return query
    select p.id, p.full_name, public.person_position_label(p.id)
      from public.profiles p
     where p.id = any (coalesce(p_ids, '{}'))
       and exists (
         select 1
           from public.meetings m
          where public.can_view_meeting(m.id)
            and (m.leader_id = p.id or m.notetaker_id = p.id or m.moderator_id = p.id
                 or exists (select 1 from public.meeting_participants mp where mp.meeting_id = m.id and mp.user_id = p.id)
                 or exists (select 1 from public.meeting_agendas ag where ag.meeting_id = m.id and ag.owner_id = p.id))
       )
     order by p.full_name, p.id;
end;
$$;

revoke all on function public.person_position_label(uuid) from public, anon, authenticated;
revoke all on function public.assignable_people()         from public, anon;
revoke all on function public.visible_people(uuid[])      from public, anon;

grant execute on function public.assignable_people()      to authenticated;
grant execute on function public.visible_people(uuid[])   to authenticated;

commit;

-- =====================================================================
-- ROLLBACK (manual):
--   begin;
--   drop function public.visible_people(uuid[]), public.assignable_people(), public.person_position_label(uuid);
--   commit;
-- =====================================================================
