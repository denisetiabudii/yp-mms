-- =====================================================================
-- Tahap A: jabatan per node organisasi (rancangan docs/production/DESIGN_POSITIONS_PER_NODE_AND_SCOPED_ADMIN.md, keputusan pemilik 2026-12-11).
-- Setiap node (grup, unit, departemen, divisi) memiliki daftar jabatannya sendiri, dan tiap jabatan di node itu terikat pada satu role
-- aplikasi. Penugasan hanya boleh memakai jabatan yang tersedia di node-nya dan yang role-nya sesuai dengan role akun.
-- Role akun masih diisi manual (Tahap B akan menghitungnya dari penugasan). Penugasan lama TIDAK diubah; yang tidak selaras
-- ditampilkan lewat admin_assignment_mismatches() untuk dikoreksi.
-- =====================================================================

begin;

create table public.node_positions (
  id           uuid primary key default gen_random_uuid(),
  org_node_id  uuid not null references public.org_nodes (id) on delete cascade,
  position_id  uuid not null references public.positions (id) on delete restrict,
  app_role     public.app_role not null check (app_role in ('ceo', 'direktur_unit', 'manager', 'kepala_divisi', 'staff')),
  created_at   timestamptz not null default now(),
  unique (org_node_id, position_id)
);

create index node_positions_position_idx on public.node_positions (position_id);

comment on table public.node_positions is 'Jabatan yang tersedia di sebuah node organisasi, beserta role aplikasi yang diberikannya. Ditulis hanya lewat fungsi admin.';

alter table public.node_positions enable row level security;

create policy "node_positions_select" on public.node_positions
  for select to authenticated using ((select public.is_session_valid()));

revoke all on public.node_positions from anon, authenticated;
grant select on public.node_positions to authenticated;

-- Nama jabatan baku -> role aplikasi yang diberikannya.
create function public.default_position_role(p_name text)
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
         end;
$$;

-- Role akun cocok dengan role jabatan: sama, atau akun Notulis / Pimpinan Rapat (peran per rapat) memegang jabatan setara Staff.
-- Super Admin tidak diikat (di luar struktur jabatan sampai Tahap C).
create function public.position_role_matches(p_account public.app_role, p_position public.app_role)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_account = 'super_admin'
      or p_account = p_position
      or (p_account in ('notulis', 'pimpinan_rapat') and p_position = 'staff');
$$;

create function public.role_label(p_role public.app_role)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_role
           when 'super_admin' then 'Super Admin Grup'
           when 'ceo' then 'CEO Grup'
           when 'direktur_unit' then 'Direktur/Mudir Unit'
           when 'manager' then 'Manager'
           when 'kepala_divisi' then 'Kepala Divisi/Koordinator'
           when 'notulis' then 'Notulis'
           when 'staff' then 'Staff/Karyawan'
           when 'pimpinan_rapat' then 'Pimpinan Rapat'
         end;
$$;

-- Jabatan bawaan sebuah node menurut tingkatnya (dapat diubah Super Admin sesudahnya).
create function public.seed_node_positions(p_node uuid)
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
           when 'grup' then array['ceo', 'direktur', 'manager', 'kepala divisi', 'koordinator', 'staff']
           when 'unit' then array['direktur', 'mudir', 'manager', 'kepala divisi', 'koordinator', 'staff']
           when 'departemen' then array['manager', 'kepala divisi', 'koordinator', 'staff']
           else array['kepala divisi', 'koordinator', 'staff']
         end)
  on conflict (org_node_id, position_id) do nothing;
end;
$$;

revoke all on function public.seed_node_positions(uuid) from public, anon, authenticated;

create function public.org_nodes_seed_positions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.seed_node_positions(new.id);

  return null;
end;
$$;

revoke all on function public.org_nodes_seed_positions() from public, anon, authenticated;

create trigger org_nodes_seed_positions
  after insert on public.org_nodes
  for each row execute function public.org_nodes_seed_positions();

-- Node dan penugasan yang sudah ada: bawaan per tingkat, lalu pasangan (node, jabatan) yang sudah dipegang
-- dengan role tertinggi pemegangnya (Notulis dan Pimpinan Rapat dihitung sebagai Staff).
select public.seed_node_positions(n.id) from public.org_nodes n;

insert into public.node_positions (org_node_id, position_id, app_role)
select h.org_node_id, h.position_id, h.best
  from (
    select ua.org_node_id, ua.position_id,
           (array['ceo', 'direktur_unit', 'manager', 'kepala_divisi', 'staff'])[
             min(case pr.role::text
                   when 'ceo' then 1 when 'direktur_unit' then 2 when 'manager' then 3 when 'kepala_divisi' then 4 else 5
                 end)
           ]::public.app_role as best
      from public.user_assignments ua
      join public.profiles pr on pr.id = ua.user_id
     where pr.role <> 'super_admin'
     group by ua.org_node_id, ua.position_id
  ) h
on conflict (org_node_id, position_id) do nothing;

-- Penugasan baru wajib memakai jabatan yang tersedia di node-nya dan yang role-nya sesuai dengan role akun.
create function public.user_assignments_position_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pos_role public.app_role;
  v_role     public.app_role;
  v_pos_name text;
  v_node_name text;
begin
  select np.app_role into v_pos_role
    from public.node_positions np
   where np.org_node_id = new.org_node_id and np.position_id = new.position_id;

  if v_pos_role is null then
    select p.name into v_pos_name from public.positions p where p.id = new.position_id;
    select n.name into v_node_name from public.org_nodes n where n.id = new.org_node_id;

    raise exception 'Jabatan "%" tidak tersedia di "%". Tambahkan jabatan itu pada struktur node tersebut lebih dulu.', v_pos_name, v_node_name
      using errcode = '22023';
  end if;

  select pr.role into v_role from public.profiles pr where pr.id = new.user_id;

  if v_role is not null and not public.position_role_matches(v_role, v_pos_role) then
    select p.name into v_pos_name from public.positions p where p.id = new.position_id;

    raise exception 'Jabatan "%" memberi hak % sedangkan role akun ini %. Samakan role akun atau pilih jabatan lain.',
      v_pos_name, public.role_label(v_pos_role), public.role_label(v_role)
      using errcode = '22023';
  end if;

  return new;
end;
$$;

revoke all on function public.user_assignments_position_guard() from public, anon, authenticated;

create trigger user_assignments_position_guard
  before insert or update of user_id, org_node_id, position_id on public.user_assignments
  for each row execute function public.user_assignments_position_guard();

-- Menambah atau mengubah jabatan di sebuah node. Role jabatan yang sedang dipegang hanya boleh diubah bila semua pemegangnya tetap cocok.
create function public.admin_save_node_position(p_node uuid, p_position uuid, p_role public.app_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_node public.org_nodes;
  v_pos  public.positions;
  v_old  public.app_role;
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select * into v_node from public.org_nodes n where n.id = p_node;
  select * into v_pos from public.positions p where p.id = p_position and p.is_active;

  if v_node.id is null or v_node.is_active is not true then
    raise exception 'Unit atau departemen tidak ditemukan atau tidak aktif.' using errcode = '22023';
  end if;
  if v_pos.id is null then
    raise exception 'Jabatan tidak ditemukan atau tidak aktif.' using errcode = '22023';
  end if;
  if p_role is null or p_role not in ('ceo', 'direktur_unit', 'manager', 'kepala_divisi', 'staff') then
    raise exception 'Role jabatan tidak valid.' using errcode = '22023';
  end if;

  select np.app_role into v_old from public.node_positions np where np.org_node_id = p_node and np.position_id = p_position;

  if v_old is not null and v_old <> p_role and exists (
       select 1 from public.user_assignments ua join public.profiles pr on pr.id = ua.user_id
        where ua.org_node_id = p_node and ua.position_id = p_position and not public.position_role_matches(pr.role, p_role)) then
    raise exception 'Role jabatan ini tidak dapat diubah karena ada akun pemegangnya yang rolenya tidak cocok dengan role baru.' using errcode = '22023';
  end if;

  insert into public.node_positions (org_node_id, position_id, app_role)
  values (p_node, p_position, p_role)
  on conflict (org_node_id, position_id) do update set app_role = excluded.app_role;

  perform public.write_audit(case when v_old is null then 'Tambah jabatan' else 'Ubah jabatan' end, 'Jabatan',
    v_node.name || ' · ' || v_pos.name, 'Jabatan di struktur organisasi disimpan (hak: ' || public.role_label(p_role) || ').');
end;
$$;

revoke all on function public.admin_save_node_position(uuid, uuid, public.app_role) from public, anon;
grant execute on function public.admin_save_node_position(uuid, uuid, public.app_role) to authenticated;

-- Menghapus jabatan dari sebuah node; ditolak bila masih dipegang akun.
create function public.admin_remove_node_position(p_node uuid, p_position uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_label text;
  v_held  integer;
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select n.name || ' · ' || p.name into v_label
    from public.node_positions np
    join public.org_nodes n on n.id = np.org_node_id
    join public.positions p on p.id = np.position_id
   where np.org_node_id = p_node and np.position_id = p_position;

  if v_label is null then
    raise exception 'Jabatan tidak ditemukan di unit ini.' using errcode = 'P0002';
  end if;

  select count(*) into v_held from public.user_assignments ua where ua.org_node_id = p_node and ua.position_id = p_position;

  if v_held > 0 then
    raise exception 'Jabatan ini masih dipegang % akun. Pindahkan penugasannya lebih dulu.', v_held using errcode = '23503';
  end if;

  delete from public.node_positions where org_node_id = p_node and position_id = p_position;

  perform public.write_audit('Hapus jabatan', 'Jabatan', v_label, 'Jabatan dihapus dari struktur organisasi.');
end;
$$;

revoke all on function public.admin_remove_node_position(uuid, uuid) from public, anon;
grant execute on function public.admin_remove_node_position(uuid, uuid) to authenticated;

-- Laporan penugasan yang role akunnya tidak cocok dengan role jabatannya (data lama), untuk dikoreksi pemilik.
create function public.admin_assignment_mismatches()
returns table (
  user_id        uuid,
  full_name      text,
  account_role   public.app_role,
  org_node_id    uuid,
  node_name      text,
  position_id    uuid,
  position_name  text,
  position_role  public.app_role
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  return query
    select pr.id, pr.full_name, pr.role, n.id, n.name, p.id, p.name, np.app_role
      from public.user_assignments ua
      join public.profiles pr on pr.id = ua.user_id
      join public.org_nodes n on n.id = ua.org_node_id
      join public.positions p on p.id = ua.position_id
      join public.node_positions np on np.org_node_id = ua.org_node_id and np.position_id = ua.position_id
     where not public.position_role_matches(pr.role, np.app_role)
     order by pr.full_name, n.name;
end;
$$;

revoke all on function public.admin_assignment_mismatches() from public, anon;
grant execute on function public.admin_assignment_mismatches() to authenticated;

commit;

-- =====================================================================
-- ROLLBACK (manual): begin; drop trigger user_assignments_position_guard on public.user_assignments;
--   drop trigger org_nodes_seed_positions on public.org_nodes;
--   drop function public.admin_assignment_mismatches(), public.admin_remove_node_position(uuid, uuid),
--     public.admin_save_node_position(uuid, uuid, public.app_role), public.user_assignments_position_guard(),
--     public.org_nodes_seed_positions(), public.seed_node_positions(uuid), public.role_label(public.app_role),
--     public.position_role_matches(public.app_role, public.app_role), public.default_position_role(text);
--   drop table public.node_positions; commit;
-- =====================================================================
