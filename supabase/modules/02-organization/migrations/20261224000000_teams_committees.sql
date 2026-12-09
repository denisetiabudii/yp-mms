-- =====================================================================
-- YP-MMS — tim dan komite (PRD §6 "tim/komite (opsional)"; keputusan pemilik 2026-12-07: "sesuai logika bisnis, relevan dengan PRD")
-- Prasyarat: 20261112000000 (struktur organisasi), 20261206000000 (is_workflow_user), 20261211000000 (write_audit dengan entitas).
--
-- Logika bisnis yang dipilih:
--   * Tim/komite adalah KELOMPOK ORANG lintas unit (mis. Komite Audit Internal, Tim Ramadan), bukan tingkat hierarki organisasi.
--     Menjadikannya tingkat hierarki akan memberi cakupan organisasi baru (rapat Internal terlihat oleh anggota), dan itu tidak
--     dinyatakan PRD. Karena itu tim TIDAK memberi hak akses apa pun: visibilitas rapat tetap dari unit, keterlibatan, dan izin.
--   * Kegunaannya: mengundang anggota tim sekaligus sebagai peserta rapat (form rapat "Tambah dari tim"). Setiap peserta tetap
--     diperiksa aturan rapat yang sudah ada (aktif, bukan Super Admin, dapat dipilih oleh pembuat rapat).
--   * Hanya Super Admin yang membuat, mengubah, menonaktifkan tim, dan mengatur anggotanya; semua perubahan diaudit.
--   * Pengguna alur kerja dapat membaca tim aktif beserta anggotanya (untuk pemilih peserta). Tidak ada tulis langsung dari klien.
-- Pengetatan (temuan uji RLS seluruh tabel, 2026-12-07): katalog roles, permissions, role_permissions (20261218000000) terbaca oleh
-- peran authenticated TANPA sesi sah (using true). Isinya hanya katalog, tetapi aturan "tanpa sesi sah tidak ada baris" berlaku
-- untuk semua tabel; kini mensyaratkan is_session_valid().
-- =====================================================================

begin;

create table public.teams (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 3 and 100),
  description text check (description is null or char_length(description) <= 300),
  is_active   boolean not null default true,
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create unique index teams_name_unique on public.teams (lower(btrim(name)));

create table public.team_members (
  team_id  uuid not null references public.teams (id) on delete cascade,
  user_id  uuid not null references public.profiles (id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (team_id, user_id)
);

create index team_members_user on public.team_members (user_id);

alter table public.teams enable row level security;
alter table public.team_members enable row level security;

create policy "teams_select" on public.teams
  for select to authenticated
  using ((select public.is_super_admin()) or (is_active and (select public.is_workflow_user())));

create policy "team_members_select" on public.team_members
  for select to authenticated
  using (exists (select 1 from public.teams t where t.id = team_members.team_id));

revoke all on public.teams, public.team_members from anon, authenticated;
grant select on public.teams, public.team_members to authenticated;

-- Simpan tim (baru bila p_id null). Mengembalikan id.
create function public.admin_save_team(p_id uuid, p_name text, p_description text, p_active boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id   uuid;
  v_old  public.teams;
  v_name text := btrim(coalesce(p_name, ''));
  v_desc text := nullif(btrim(coalesce(p_description, '')), '');
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if char_length(v_name) not between 3 and 100 then
    raise exception 'Nama tim 3–100 karakter.' using errcode = '22023';
  end if;
  if v_desc is not null and char_length(v_desc) > 300 then
    raise exception 'Deskripsi maksimal 300 karakter.' using errcode = '22023';
  end if;
  if exists (select 1 from public.teams t where lower(btrim(t.name)) = lower(v_name) and t.id is distinct from p_id) then
    raise exception 'Nama tim sudah dipakai.' using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.teams (name, description, is_active, created_by)
    values (v_name, v_desc, coalesce(p_active, true), (select auth.uid()))
    returning id into v_id;

    perform set_config('yp.audit_entity', v_id::text, true);
    perform public.write_audit('Buat', 'Tim', v_name, 'Tim/komite dibuat.');
  else
    select * into v_old from public.teams where id = p_id for update;

    if not found then
      raise exception 'Tim tidak ditemukan.' using errcode = 'P0002';
    end if;

    update public.teams
       set name = v_name, description = v_desc, is_active = coalesce(p_active, v_old.is_active), updated_at = now()
     where id = p_id
    returning id into v_id;

    perform set_config('yp.audit_entity', v_id::text, true);
    perform public.write_audit(
      case when v_old.is_active and not coalesce(p_active, v_old.is_active) then 'Nonaktifkan'
           when not v_old.is_active and coalesce(p_active, v_old.is_active) then 'Aktifkan' else 'Ubah' end,
      'Tim', v_name,
      'Tim/komite diperbarui' || case when v_old.name <> v_name then ' (nama sebelumnya: ' || v_old.name || ')' else '' end || '.');
  end if;

  return v_id;
end;
$$;

revoke all on function public.admin_save_team(uuid, text, text, boolean) from public, anon;
grant execute on function public.admin_save_team(uuid, text, text, boolean) to authenticated;

-- Ganti seluruh anggota tim. Anggota harus aktif dan bukan Super Admin (sama dengan aturan peserta rapat).
create function public.admin_set_team_members(p_team uuid, p_users uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name  text;
  v_users uuid[] := coalesce(array(select distinct u from unnest(coalesce(p_users, '{}'::uuid[])) u where u is not null), '{}');
  v_added integer;
  v_removed integer;
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select t.name into v_name from public.teams t where t.id = p_team for update;

  if v_name is null then
    raise exception 'Tim tidak ditemukan.' using errcode = 'P0002';
  end if;
  if cardinality(v_users) > 200 then
    raise exception 'Anggota tim maksimal 200 orang.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_users) u
              where not exists (select 1 from public.profiles p where p.id = u and p.is_active and p.role <> 'super_admin')) then
    raise exception 'Anggota tim harus pengguna aktif dan bukan Super Admin.' using errcode = '22023';
  end if;

  delete from public.team_members m where m.team_id = p_team and not (m.user_id = any (v_users));
  get diagnostics v_removed = row_count;

  insert into public.team_members (team_id, user_id) select p_team, u from unnest(v_users) u on conflict do nothing;
  get diagnostics v_added = row_count;

  if v_added + v_removed > 0 then
    perform set_config('yp.audit_entity', p_team::text, true);
    perform public.write_audit('Ubah', 'Tim', v_name, 'Anggota tim diperbarui: ' || v_added || ' ditambahkan, ' || v_removed || ' dikeluarkan.');
  end if;

  return cardinality(v_users);
end;
$$;

revoke all on function public.admin_set_team_members(uuid, uuid[]) from public, anon;
grant execute on function public.admin_set_team_members(uuid, uuid[]) to authenticated;

alter policy "roles_select" on public.roles using ((select public.is_session_valid()));
alter policy "permissions_select" on public.permissions using ((select public.is_session_valid()));
alter policy "role_permissions_select" on public.role_permissions using ((select public.is_session_valid()));

commit;

-- =====================================================================
-- ROLLBACK MANUAL: drop function public.admin_set_team_members(uuid, uuid[]), public.admin_save_team(uuid, text, text, boolean);
--   drop table public.team_members; drop table public.teams; kebijakan roles_select, permissions_select, role_permissions_select
--   kembali ke using (true).
-- =====================================================================
