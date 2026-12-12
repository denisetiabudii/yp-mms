-- =====================================================================
-- Jabatan "Notulis" tersedia lagi di setiap node (laporan pemilik 2026-12-12: "notulisnya hilang"). Sejak jabatan dibatasi per node (20270103000000),
-- "Notulis" tidak termasuk jabatan bawaan sehingga hilang dari pilihan jabatan. Notulis kembali sebagai jabatan dengan hak akses Staff; penunjukan
-- sebagai notulis sebuah rapat tetap dilakukan per rapat (kolom notetaker_id), bukan lewat role akun.
-- =====================================================================

begin;

create or replace function public.default_position_role(p_name text)
returns public.app_role
language sql
immutable
set search_path = ''
as $$
  select case lower(btrim(p_name))
           when 'ceo' then 'ceo'::public.app_role
           when 'direktur' then 'direktur_unit'::public.app_role
           when 'mudir' then 'direktur_unit'::public.app_role
           when 'manager' then 'manager'::public.app_role
           when 'kepala divisi' then 'kepala_divisi'::public.app_role
           when 'koordinator' then 'kepala_divisi'::public.app_role
           when 'staff' then 'staff'::public.app_role
           when 'notulis' then 'staff'::public.app_role
         end;
$$;

create or replace function public.seed_node_positions(p_node uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind public.org_kind;
begin
  select n.kind into v_kind from public.org_nodes n where n.id = p_node;

  if v_kind is null then
    return;
  end if;

  insert into public.node_positions (org_node_id, position_id, app_role)
  select p_node, p.id, public.default_position_role(p.name)
    from public.positions p
   where public.default_position_role(p.name) is not null
     and lower(btrim(p.name)) = any (case v_kind::text
           when 'grup' then array['ceo', 'direktur', 'manager', 'kepala divisi', 'koordinator', 'staff', 'notulis']
           when 'unit' then array['direktur', 'mudir', 'manager', 'kepala divisi', 'koordinator', 'staff', 'notulis']
           when 'departemen' then array['manager', 'kepala divisi', 'koordinator', 'staff', 'notulis']
           else array['kepala divisi', 'koordinator', 'staff', 'notulis']
         end)
  on conflict (org_node_id, position_id) do nothing;
end;
$$;

-- Node yang sudah ada mendapat jabatan Notulis (yang sudah punya dibiarkan).
select public.seed_node_positions(n.id) from public.org_nodes n;

commit;

-- =====================================================================
-- ROLLBACK (manual): jalankan ulang default_position_role dan seed_node_positions dari 20270103000000_node_positions.sql; hapus baris node_positions
--   untuk jabatan Notulis yang belum dipegang akun bila diinginkan.
-- =====================================================================
