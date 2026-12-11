-- =====================================================================
-- Tahap B1: role akun mengikuti jabatan (rancangan docs/production/DESIGN_POSITIONS_PER_NODE_AND_SCOPED_ADMIN.md 3.2, keputusan pemilik 2026-12-11).
-- Role akun dihitung dari penugasannya: role tertinggi di antara jabatan yang dipegang (jabatan per node, migrasi 20270103000000).
-- Super Admin tidak diturunkan dari jabatan. Akun tanpa penugasan mempertahankan rolenya. Akun lama berrole Notulis atau Pimpinan Rapat
-- yang memegang jabatan setara Staff tidak diubah (peran per rapat); akun baru tidak lagi diberi role itu.
-- Catatan: cakupan per penugasan (Manager di departemen A tidak memberi hak Manager di departemen B) adalah Tahap B2.
-- Penugasan yang sudah ada TIDAK diubah rolenya oleh migrasi ini; yang belum selaras tampil di admin_assignment_mismatches() dan dapat
-- diselaraskan Super Admin lewat admin_realign_account_roles().
-- =====================================================================

begin;

create function public.derived_account_role(p_user uuid)
returns public.app_role
language sql
stable
security definer
set search_path = ''
as $$
  select (array['ceo', 'direktur_unit', 'manager', 'kepala_divisi', 'staff'])[
           min(case np.app_role::text
                 when 'ceo' then 1 when 'direktur_unit' then 2 when 'manager' then 3 when 'kepala_divisi' then 4 else 5
               end)
         ]::public.app_role
    from public.user_assignments ua
    join public.node_positions np on np.org_node_id = ua.org_node_id and np.position_id = ua.position_id
   where ua.user_id = p_user;
$$;

revoke all on function public.derived_account_role(uuid) from public, anon, authenticated;

-- Selaraskan role satu akun dengan jabatannya. Mengembalikan true bila rolenya berubah.
create function public.resync_account_role(p_user uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role    public.app_role;
  v_derived public.app_role;
begin
  select p.role into v_role from public.profiles p where p.id = p_user;

  if v_role is null or v_role = 'super_admin' then
    return false;
  end if;

  v_derived := public.derived_account_role(p_user);

  if v_derived is null or v_derived = v_role or (v_role in ('notulis', 'pimpinan_rapat') and v_derived = 'staff') then
    return false;
  end if;

  update public.profiles set role = v_derived where id = p_user;

  perform public.write_audit('Ubah role', 'Pengguna', (select p.full_name from public.profiles p where p.id = p_user), 'Role pengguna mengikuti jabatannya.',
    jsonb_build_array(jsonb_build_object('field', 'Role', 'before', v_role::text, 'after', v_derived::text)));

  return true;
end;
$$;

revoke all on function public.resync_account_role(uuid) from public, anon, authenticated;

create function public.user_assignments_sync_role()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    perform public.resync_account_role(old.user_id);
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    perform public.resync_account_role(new.user_id);
  end if;

  return null;
end;
$$;

revoke all on function public.user_assignments_sync_role() from public, anon, authenticated;

create trigger user_assignments_sync_role
  after insert or update or delete on public.user_assignments
  for each row execute function public.user_assignments_sync_role();

-- Penugasan hanya memeriksa bahwa jabatan tersedia di node-nya; role akun kini mengikuti jabatan, bukan sebaliknya.
create or replace function public.user_assignments_position_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pos_name  text;
  v_node_name text;
begin
  if not exists (select 1 from public.node_positions np where np.org_node_id = new.org_node_id and np.position_id = new.position_id) then
    select p.name into v_pos_name from public.positions p where p.id = new.position_id;
    select n.name into v_node_name from public.org_nodes n where n.id = new.org_node_id;

    raise exception 'Jabatan "%" tidak tersedia di "%". Tambahkan jabatan itu pada struktur node tersebut lebih dulu.', v_pos_name, v_node_name
      using errcode = '22023';
  end if;

  return new;
end;
$$;

-- Role akun hanya dapat diatur ke Super Admin atau dicabut darinya; selebihnya mengikuti jabatan. Akun tanpa penugasan boleh diberi role apa pun
-- (sementara, sebelum penugasan dibuat; role lalu mengikuti jabatan begitu penugasan ada).
create or replace function public.admin_set_user_role(p_user uuid, p_role public.app_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old     public.app_role;
  v_name    text;
  v_derived public.app_role;
  v_new     public.app_role := p_role;
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  v_old  := (select p.role from public.profiles p where p.id = p_user);
  v_name := (select p.full_name from public.profiles p where p.id = p_user);

  if v_old is null then
    raise exception 'Pengguna tidak ditemukan.';
  end if;

  v_derived := public.derived_account_role(p_user);

  if v_new <> 'super_admin' and v_derived is not null then
    -- Mencabut Super Admin: role kembali mengikuti jabatan. Mengubah role lain: harus sama dengan hak akses jabatan.
    if v_old = 'super_admin' then
      v_new := v_derived;
    elsif not (v_new = v_derived or (v_new in ('notulis', 'pimpinan_rapat') and v_derived = 'staff')) then
      raise exception 'Hak akses akun ini ditentukan oleh jabatannya (%). Ubah penugasan akun untuk mengubah hak aksesnya.', public.role_label(v_derived)
        using errcode = '22023';
    end if;
  end if;

  if v_old = v_new then
    return;
  end if;

  update public.profiles set role = v_new where id = p_user;

  perform public.write_audit(
    'Ubah role', 'Pengguna', v_name, 'Role pengguna diubah.',
    jsonb_build_array(jsonb_build_object('field', 'Role', 'before', v_old::text, 'after', v_new::text))
  );
end;
$$;

-- Mengubah role sebuah jabatan menyelaraskan role semua pemegangnya (tidak lagi ditolak karena pemegangnya "tidak cocok").
create or replace function public.admin_save_node_position(p_node uuid, p_position uuid, p_role public.app_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_node public.org_nodes;
  v_pos  public.positions;
  v_old  public.app_role;
  v_user uuid;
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

  insert into public.node_positions (org_node_id, position_id, app_role)
  values (p_node, p_position, p_role)
  on conflict (org_node_id, position_id) do update set app_role = excluded.app_role;

  if v_old is not null and v_old <> p_role then
    for v_user in select ua.user_id from public.user_assignments ua where ua.org_node_id = p_node and ua.position_id = p_position loop
      perform public.resync_account_role(v_user);
    end loop;
  end if;

  perform public.write_audit(case when v_old is null then 'Tambah jabatan' else 'Ubah jabatan' end, 'Jabatan',
    v_node.name || ' · ' || v_pos.name, 'Jabatan di struktur organisasi disimpan (hak: ' || public.role_label(p_role) || ').');
end;
$$;

-- Selaraskan semua akun yang rolenya belum mengikuti jabatan. Hanya Super Admin; setiap perubahan diaudit. Mengembalikan jumlah akun yang berubah.
create function public.admin_realign_account_roles()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row   record;
  v_count integer := 0;
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  for v_row in select p.id from public.profiles p where p.role <> 'super_admin' and p.is_active order by p.full_name loop
    if public.resync_account_role(v_row.id) then
      v_count := v_count + 1;
    end if;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.admin_realign_account_roles() from public, anon;
grant execute on function public.admin_realign_account_roles() to authenticated;

commit;

-- =====================================================================
-- ROLLBACK (manual): begin; drop trigger user_assignments_sync_role on public.user_assignments;
--   drop function public.admin_realign_account_roles(), public.user_assignments_sync_role(), public.resync_account_role(uuid),
--     public.derived_account_role(uuid);
--   lalu jalankan ulang user_assignments_position_guard dan admin_save_node_position dari 20270103000000_node_positions.sql dan
--   admin_set_user_role dari 20261114000000_audit_password_delete.sql; commit;
-- =====================================================================
