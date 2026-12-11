-- =====================================================================
-- Tahap C: Super Admin bertingkat (rancangan docs/production/DESIGN_POSITIONS_PER_NODE_AND_SCOPED_ADMIN.md 3.3, 3.3a, 3.3b, 3.9; keputusan pemilik 2026-12-11).
--  * Super Admin Grup = akun berrole super_admin TANPA baris di admin_scopes: wewenang penuh seperti sebelumnya.
--  * Super Admin Unit (atau turunannya) = akun berrole super_admin DENGAN baris di admin_scopes: hanya node itu dan turunannya.
-- GAGAL-TERTUTUP: is_super_admin() kini berarti Super Admin Grup. Seluruh fungsi dan kebijakan yang belum diubah (pengaturan global, jenis rapat,
-- audit, sistem, dan seterusnya) otomatis tertutup bagi Super Admin Unit; hanya fungsi di bawah yang sengaja dibuka dengan pemeriksaan cakupan.
-- Super Admin Grup dapat melihat semua pengguna tetapi tidak mengubah akun di node yang diurus Super Admin anak (3.9).
-- Kedalaman: org_nodes.admin_depth ('unit' atau 'divisi') menentukan apakah Super Admin Unit boleh menunjuk Super Admin di bawah unitnya.
-- Unit tanpa Super Admin Unit diurus langsung oleh Super Admin Grup (3.3b). Persetujuan CEO atas tindakan terhadap Super Admin bawahan: Tahap G.
-- Belum dalam migrasi ini: audit log per unit (audit_logs belum memuat node) dan pemberitahuan khusus Super Admin Grup.
-- =====================================================================

begin;

create table public.admin_scopes (
  user_id      uuid primary key references public.profiles (id) on delete cascade,
  org_node_id  uuid not null references public.org_nodes (id) on delete restrict,
  appointed_by uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now()
);

create index admin_scopes_node_idx on public.admin_scopes (org_node_id);

comment on table public.admin_scopes is 'Cakupan Super Admin Unit/turunan. Akun super_admin tanpa baris di sini adalah Super Admin Grup. Ditulis hanya lewat fungsi admin.';

alter table public.admin_scopes enable row level security;
create policy "admin_scopes_select" on public.admin_scopes
  for select to authenticated using ((select public.is_session_valid()) and user_id = (select auth.uid()));
revoke all on public.admin_scopes from anon, authenticated;
grant select on public.admin_scopes to authenticated;

alter table public.org_nodes add column admin_depth text not null default 'unit' check (admin_depth in ('unit', 'divisi'));
comment on column public.org_nodes.admin_depth is 'Hanya bermakna untuk unit: unit = satu tingkat Super Admin; divisi = Super Admin Unit boleh menunjuk Super Admin turunan.';

-- Super Admin mana pun (Grup atau Unit): definisi lama is_super_admin().
create function public.is_any_super_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_session_valid()
     and exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'super_admin');
$$;

revoke all on function public.is_any_super_admin() from public, anon;
grant execute on function public.is_any_super_admin() to authenticated;

-- Super Admin Grup (wewenang penuh). Gagal-tertutup bagi Super Admin Unit.
create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_any_super_admin()
     and not exists (select 1 from public.admin_scopes s where s.user_id = (select auth.uid()));
$$;

create or replace function public.is_super_admin_reader()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_any_super_admin();
$$;

-- Node yang dikelola pemanggil: seluruh pohon untuk Super Admin Grup; node cakupan beserta turunannya untuk Super Admin Unit.
create function public.my_admin_nodes()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  with recursive scope as (
    select s.org_node_id as id from public.admin_scopes s where s.user_id = (select auth.uid()) and public.is_any_super_admin()
    union
    select n.id from public.org_nodes n join scope sc on n.parent_id = sc.id
  )
  select id from scope
  union
  select n.id from public.org_nodes n where public.is_super_admin();
$$;

revoke all on function public.my_admin_nodes() from public, anon;
grant execute on function public.my_admin_nodes() to authenticated;

-- Super Admin Grup melihat semua cakupan; Super Admin Unit melihat cakupan yang berada di bawah jangkauannya.
alter policy "admin_scopes_select" on public.admin_scopes
  using ((select public.is_session_valid()) and (user_id = (select auth.uid()) or (select public.is_super_admin())
         or ((select public.is_any_super_admin()) and org_node_id in (select public.my_admin_nodes()))));

create function public.can_admin_node(p_node uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_node in (select public.my_admin_nodes()), false);
$$;

revoke all on function public.can_admin_node(uuid) from public, anon;
grant execute on function public.can_admin_node(uuid) to authenticated;

-- Node ini (atau induknya) berada di bawah cakupan seorang Super Admin Unit.
create function public.node_has_scoped_admin(p_node uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with recursive up as (
    select n.id, n.parent_id from public.org_nodes n where n.id = p_node
    union
    select n.id, n.parent_id from public.org_nodes n join up on n.id = up.parent_id
  )
  -- Hanya Super Admin Unit yang masih aktif; bila ia dinonaktifkan, unit itu kembali diurus langsung oleh Super Admin Grup (3.3b).
  select exists (select 1 from public.admin_scopes s join up on up.id = s.org_node_id
                   join public.profiles pr on pr.id = s.user_id and pr.is_active and pr.role = 'super_admin');
$$;

revoke all on function public.node_has_scoped_admin(uuid) from public, anon;
grant execute on function public.node_has_scoped_admin(uuid) to authenticated;

-- Boleh mengubah akun ini? Super Admin Grup: ya, kecuali akun yang penugasannya berada di node yang diurus Super Admin anak (hanya melihat).
-- Super Admin Unit: hanya akun biasa yang seluruh penugasannya dalam cakupannya (atau yang belum punya penugasan); tidak pernah sesama Super Admin.
create function public.can_admin_user(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    case
      when not public.is_any_super_admin() then false
      when public.is_super_admin() then
        not exists (select 1 from public.user_assignments ua where ua.user_id = p_user and public.node_has_scoped_admin(ua.org_node_id))
      else
        exists (select 1 from public.profiles pr where pr.id = p_user and pr.role <> 'super_admin')
        and not exists (select 1 from public.user_assignments ua where ua.user_id = p_user and ua.org_node_id not in (select public.my_admin_nodes()))
    end, false);
$$;

revoke all on function public.can_admin_user(uuid) from public, anon;
grant execute on function public.can_admin_user(uuid) to authenticated;

-- Boleh melihat akun ini dalam daftar pengelolaan? Super Admin Grup: semua. Super Admin Unit: akun yang ada penugasannya dalam cakupan atau belum punya penugasan.
create function public.can_view_admin_user(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    case
      when not public.is_any_super_admin() then false
      when public.is_super_admin() then true
      else (exists (select 1 from public.profiles pr where pr.id = p_user and pr.role <> 'super_admin')
            and (exists (select 1 from public.user_assignments ua where ua.user_id = p_user and ua.org_node_id in (select public.my_admin_nodes()))
                 or not exists (select 1 from public.user_assignments ua where ua.user_id = p_user)))
           -- Super Admin turunan di bawah cakupannya dapat dilihat (bukan diubah) agar dapat dikelola lewat penunjukan dan persetujuan.
           or exists (select 1 from public.admin_scopes s where s.user_id = p_user and s.org_node_id in (select public.my_admin_nodes())
                       and s.org_node_id not in (select s2.org_node_id from public.admin_scopes s2 where s2.user_id = (select auth.uid())))
    end, false);
$$;

revoke all on function public.can_view_admin_user(uuid) from public, anon;
grant execute on function public.can_view_admin_user(uuid) to authenticated;

-- Minimal satu Super Admin GRUP aktif (Super Admin Unit tidak menggantikannya).
create or replace function public.profiles_keep_super_admin()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  demoting boolean;
begin
  if old.role = 'super_admin' and old.is_active and not exists (select 1 from public.admin_scopes s where s.user_id = old.id) then
    if tg_op = 'DELETE' then
      demoting := true;
    else
      demoting := (new.role <> 'super_admin' or not new.is_active);
    end if;

    if demoting and not exists (
      select 1 from public.profiles p
       where p.id <> old.id and p.role = 'super_admin' and p.is_active
         and not exists (select 1 from public.admin_scopes s where s.user_id = p.id)
    ) then
      raise exception 'Minimal harus ada satu Super Admin aktif.';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;

  return new;
end;
$$;

-- Daftar pengguna untuk pengelolaan: Super Admin Grup melihat semua; Super Admin Unit hanya akun dalam cakupannya.
create or replace function public.admin_list_users()
returns table (
  id                 uuid,
  email              text,
  full_name          text,
  employee_no        text,
  role               public.app_role,
  is_active          boolean,
  invited_at         timestamptz,
  email_confirmed_at timestamptz,
  last_sign_in_at    timestamptz,
  created_at         timestamptz,
  password_set       boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_any_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  return query
    select p.id, u.email::text, p.full_name, p.employee_no, p.role, p.is_active,
           u.invited_at, u.email_confirmed_at, u.last_sign_in_at, p.created_at,
           (u.encrypted_password is not null and u.encrypted_password <> '')
      from public.profiles p
      join auth.users u on u.id = p.id
     where public.can_view_admin_user(p.id)
     order by p.full_name;
end;
$$;

create or replace function public.admin_update_user(p_user uuid, p_full_name text, p_employee_no text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name     text := btrim(coalesce(p_full_name, ''));
  v_no       text := nullif(btrim(coalesce(p_employee_no, '')), '');
  v_old_name text;
  v_old_no   text;
  v_changes  jsonb := '[]'::jsonb;
begin
  if not public.can_admin_user(p_user) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  if char_length(v_name) not between 2 and 120 then
    raise exception 'Nama lengkap harus 2–120 karakter.';
  end if;

  if v_no is not null and char_length(v_no) > 30 then
    raise exception 'NOID maksimal 30 karakter.';
  end if;

  if not exists (select 1 from public.profiles p where p.id = p_user) then
    raise exception 'Pengguna tidak ditemukan.';
  end if;

  v_old_name := (select p.full_name from public.profiles p where p.id = p_user);
  v_old_no   := (select p.employee_no from public.profiles p where p.id = p_user);

  update public.profiles set full_name = v_name, employee_no = v_no where id = p_user;

  if v_old_name is distinct from v_name then
    v_changes := v_changes || jsonb_build_array(jsonb_build_object('field', 'Nama', 'before', v_old_name, 'after', v_name));
  end if;

  if v_old_no is distinct from v_no then
    v_changes := v_changes || jsonb_build_array(jsonb_build_object('field', 'NOID', 'before', v_old_no, 'after', v_no));
  end if;

  if jsonb_array_length(v_changes) > 0 then
    perform public.write_audit('Ubah', 'Pengguna', v_name, 'Profil pengguna diubah.', v_changes);
  end if;
end;
$$;

create or replace function public.admin_set_user_active(p_user uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old  boolean;
  v_name text;
begin
  if not public.can_admin_user(p_user) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  v_old  := (select p.is_active from public.profiles p where p.id = p_user);
  v_name := (select p.full_name from public.profiles p where p.id = p_user);

  if v_old is null then
    raise exception 'Pengguna tidak ditemukan.';
  end if;

  if v_old = p_active then
    return;
  end if;

  update public.profiles set is_active = p_active where id = p_user;

  perform public.write_audit(
    case when p_active then 'Aktifkan' else 'Nonaktifkan' end,
    'Pengguna', v_name,
    case when p_active then 'Akun diaktifkan kembali.' else 'Akun dinonaktifkan.' end,
    jsonb_build_array(jsonb_build_object(
      'field', 'Status',
      'before', case when v_old then 'Aktif' else 'Nonaktif' end,
      'after',  case when p_active then 'Aktif' else 'Nonaktif' end
    ))
  );
end;
$$;

create or replace function public.admin_log_invite(p_email text, p_full_name text, p_role public.app_role, p_resend boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_any_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  perform public.write_audit(
    'Undang', 'Pengguna', coalesce(nullif(btrim(p_full_name), ''), p_email),
    case when p_resend then 'Undangan dikirim ulang ke ' else 'Undangan dikirim ke ' end || p_email,
    jsonb_build_array(jsonb_build_object('field', 'Role', 'after', p_role::text))
  );
end;
$$;

create or replace function public.admin_set_user_assignments(p_user uuid, p_items jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer;
  v_added   integer;
begin
  if not public.can_admin_user(p_user) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  if not exists (select 1 from public.profiles p where p.id = p_user) then
    raise exception 'Pengguna tidak ditemukan.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Format penugasan tidak valid.';
  end if;

  if jsonb_array_length(p_items) > 20 then
    raise exception 'Maksimal 20 penugasan per pengguna.';
  end if;

  -- Super Admin Unit hanya menugaskan ke node dalam cakupannya; Super Admin Grup tidak menugaskan ke unit yang punya Super Admin sendiri.
  if exists (select 1 from jsonb_to_recordset(p_items) as x(org_node_id uuid, position_id uuid) where not public.can_admin_node(x.org_node_id))
     or (public.is_super_admin() and exists (select 1 from jsonb_to_recordset(p_items) as y(org_node_id uuid, position_id uuid) where public.node_has_scoped_admin(y.org_node_id))) then
    raise exception 'Penugasan di luar cakupan administrasi Anda. Unit yang diurus Super Admin sendiri diatur olehnya.' using errcode = '42501';
  end if;

  if (select count(*) from jsonb_to_recordset(p_items) as x(org_node_id uuid, position_id uuid))
     <> (select count(*) from (
           select distinct x.org_node_id, x.position_id
             from jsonb_to_recordset(p_items) as x(org_node_id uuid, position_id uuid)
         ) d) then
    raise exception 'Ada penugasan ganda.';
  end if;

  delete from public.user_assignments ua
   where ua.user_id = p_user
     and not exists (
       select 1 from jsonb_to_recordset(p_items) as x(org_node_id uuid, position_id uuid)
        where x.org_node_id = ua.org_node_id and x.position_id = ua.position_id
     );
  get diagnostics v_deleted = row_count;

  insert into public.user_assignments (user_id, org_node_id, position_id)
  select p_user, x.org_node_id, x.position_id
    from jsonb_to_recordset(p_items) as x(org_node_id uuid, position_id uuid)
   where not exists (
     select 1 from public.user_assignments ua
      where ua.user_id = p_user
        and ua.org_node_id = x.org_node_id
        and ua.position_id = x.position_id
   );
  get diagnostics v_added = row_count;

  if v_deleted + v_added = 0 then
    return false;
  end if;

  -- Mengubah profil memicu profiles_end_sessions (sesi akun ini saja berakhir). Pemilik tidak dapat melakukannya sendiri.
  if p_user is distinct from (select auth.uid()) then
    update public.profiles set updated_at = now() where id = p_user;
    perform public.account_notice_create(p_user, 'penugasan_diubah',
      'Penugasan unit atau jabatan Anda diubah oleh administrator dan sesi Anda diakhiri. Masuk kembali untuk melanjutkan.');
  end if;

  return true;
end;
$$;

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
  if not public.can_admin_node(p_node) then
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

create or replace function public.admin_remove_node_position(p_node uuid, p_position uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_label text;
  v_held  integer;
begin
  if not public.can_admin_node(p_node) then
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

create or replace function public.can_view_meeting(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select public.can_view_meeting_ctx(
             m, (select auth.uid()), public.is_workflow_user(), public.my_role()::text,
             public.my_unit_node_ids(), array(select public.my_role_scope(array['ceo', 'direktur_unit', 'manager', 'kepala_divisi'])))
        or (m.deleted_at is null and public.is_any_super_admin()
            and exists (select 1 from public.meeting_access ma where ma.meeting_id = m.id and ma.user_id = (select auth.uid())))
      from public.meetings m
     where m.id = p_meeting
  ), false);
$$;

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

  if coalesce(cardinality(p_ids), 0) = 0 then
    return;
  end if;

  return query
    with vm as materialized (
      select m.id as meeting_id, m.leader_id, m.notetaker_id, m.moderator_id
        from public.meetings m
       where public.can_view_meeting_ctx(
               m, (select auth.uid()), (select public.is_workflow_user()), (select public.my_role()::text),
               (select public.my_unit_node_ids()), (select array(select public.my_role_scope(array['ceo', 'direktur_unit', 'manager', 'kepala_divisi']))))
          or (m.deleted_at is null and (select public.is_any_super_admin())
              and exists (select 1 from public.meeting_access ma where ma.meeting_id = m.id and ma.user_id = (select auth.uid())))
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

-- Kebijakan baca dan tulis: Super Admin Unit hanya dalam cakupannya.
alter policy "profiles_select_super_admin" on public.profiles using (public.can_view_admin_user(id));
alter policy "assignments_select_admin" on public.user_assignments using ((select public.can_view_admin_user(user_id)));
alter policy "assignment_history_select_admin" on public.user_assignment_history using ((select public.can_view_admin_user(user_id)));
alter policy "org_nodes_insert_admin" on public.org_nodes
  with check ((select public.is_super_admin()) or (parent_id is not null and (select public.can_admin_node(parent_id))));
alter policy "org_nodes_update_admin" on public.org_nodes
  using ((select public.is_super_admin()) or ((select public.can_admin_node(id)) and id not in (select s.org_node_id from public.admin_scopes s where s.user_id = (select auth.uid()))))
  with check ((select public.is_super_admin()) or ((select public.can_admin_node(id)) and id not in (select s.org_node_id from public.admin_scopes s where s.user_id = (select auth.uid()))));

-- Cakupan hilang bersama kedudukannya: akun yang tidak lagi Super Admin tidak meninggalkan baris cakupan.
create function public.profiles_drop_admin_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.admin_scopes where user_id = old.id;

  return null;
end;
$$;

revoke all on function public.profiles_drop_admin_scope() from public, anon, authenticated;

create trigger profiles_drop_admin_scope
  after update of role on public.profiles
  for each row when (old.role = 'super_admin' and new.role <> 'super_admin')
  execute function public.profiles_drop_admin_scope();

-- Menunjuk Super Admin Unit (oleh Super Admin Grup) atau Super Admin turunan (oleh Super Admin Unit pada unit berkedalaman "divisi").
-- Akun yang ditunjuk menjadi Super Admin (role super_admin) dengan cakupan node itu; ia keluar dari alur kerja rapat.
create function public.admin_set_node_admin(p_user uuid, p_node uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_node  public.org_nodes;
  v_name  text;
  v_role  public.app_role;
begin
  if not public.is_any_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select * into v_node from public.org_nodes n where n.id = p_node and n.is_active;

  if v_node.id is null then
    raise exception 'Unit atau departemen tidak ditemukan atau tidak aktif.' using errcode = '22023';
  end if;

  select pr.full_name, pr.role into v_name, v_role from public.profiles pr where pr.id = p_user and pr.is_active;

  if v_name is null then
    raise exception 'Pengguna tidak ditemukan atau tidak aktif.' using errcode = '22023';
  end if;
  if p_user = (select auth.uid()) then
    raise exception 'Anda tidak dapat menunjuk diri sendiri.' using errcode = '22023';
  end if;

  if public.is_super_admin() then
    if v_node.kind <> 'unit' then
      raise exception 'Super Admin Grup hanya menunjuk Super Admin Unit. Super Admin turunan ditunjuk oleh Super Admin unitnya.' using errcode = '22023';
    end if;
    if v_role = 'super_admin' and not exists (select 1 from public.admin_scopes s where s.user_id = p_user) then
      raise exception 'Akun ini sudah Super Admin Grup.' using errcode = '22023';
    end if;
  else
    -- Super Admin Unit: node di bawah cakupannya (bukan cakupannya sendiri), pada unit berkedalaman divisi.
    if p_node not in (select public.my_admin_nodes()) or p_node in (select s.org_node_id from public.admin_scopes s where s.user_id = (select auth.uid())) then
      raise exception 'Node di luar cakupan Anda.' using errcode = '42501';
    end if;
    if v_node.kind not in ('departemen', 'divisi') then
      raise exception 'Super Admin turunan hanya untuk departemen atau divisi.' using errcode = '22023';
    end if;
    if not exists (select 1 from public.org_nodes u where u.kind = 'unit' and u.admin_depth = 'divisi'
                    and u.id in (select s.org_node_id from public.admin_scopes s where s.user_id = (select auth.uid()))) then
      raise exception 'Unit Anda belum diizinkan memiliki Super Admin turunan (kedalaman "divisi").' using errcode = '42501';
    end if;
    if v_role = 'super_admin' then
      raise exception 'Akun ini sudah Super Admin.' using errcode = '22023';
    end if;
  end if;

  update public.profiles set role = 'super_admin' where id = p_user and role <> 'super_admin';

  insert into public.admin_scopes (user_id, org_node_id, appointed_by) values (p_user, p_node, (select auth.uid()))
  on conflict (user_id) do update set org_node_id = excluded.org_node_id, appointed_by = excluded.appointed_by;

  perform public.write_audit('Tunjuk Super Admin', 'Pengguna', v_name, 'Ditunjuk sebagai Super Admin untuk ' || v_node.name || '.',
    jsonb_build_array(jsonb_build_object('field', 'Cakupan', 'before', null, 'after', v_node.name)));
end;
$$;

revoke all on function public.admin_set_node_admin(uuid, uuid) from public, anon;
grant execute on function public.admin_set_node_admin(uuid, uuid) to authenticated;

-- Mencabut Super Admin Unit/turunan: role kembali mengikuti jabatan (atau Staff bila tanpa penugasan).
create function public.admin_remove_node_admin(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name    text;
  v_scope   uuid;
  v_derived public.app_role;
begin
  if not public.is_any_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select s.org_node_id into v_scope from public.admin_scopes s where s.user_id = p_user;

  if v_scope is null then
    raise exception 'Akun ini bukan Super Admin Unit.' using errcode = '22023';
  end if;
  -- Super Admin Grup mencabut siapa pun; Super Admin Unit hanya yang di bawah cakupannya (bukan dirinya sendiri).
  if not public.is_super_admin() and (p_user = (select auth.uid()) or v_scope not in (select public.my_admin_nodes())) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  v_name := (select pr.full_name from public.profiles pr where pr.id = p_user);
  v_derived := coalesce(public.derived_account_role(p_user), 'staff');

  delete from public.admin_scopes where user_id = p_user;
  update public.profiles set role = v_derived where id = p_user;

  perform public.write_audit('Cabut Super Admin', 'Pengguna', v_name, 'Cakupan Super Admin dicabut.',
    jsonb_build_array(jsonb_build_object('field', 'Role', 'before', 'super_admin', 'after', v_derived::text)));
end;
$$;

revoke all on function public.admin_remove_node_admin(uuid) from public, anon;
grant execute on function public.admin_remove_node_admin(uuid) to authenticated;

-- Kedalaman Super Admin sebuah unit (hanya Super Admin Grup). Menurunkan ke "unit" ditolak selama masih ada Super Admin turunan.
create function public.admin_set_unit_admin_depth(p_unit uuid, p_depth text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_unit  public.org_nodes;
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if p_depth is null or p_depth not in ('unit', 'divisi') then
    raise exception 'Kedalaman harus "unit" atau "divisi".' using errcode = '22023';
  end if;

  select * into v_unit from public.org_nodes n where n.id = p_unit and n.kind = 'unit';

  if v_unit.id is null then
    raise exception 'Unit tidak ditemukan.' using errcode = 'P0002';
  end if;
  if v_unit.admin_depth = p_depth then
    return;
  end if;

  -- Menurunkan ke "unit" ditolak selama masih ada Super Admin turunan: cabut dulu masing-masing (tindakan itu memerlukan persetujuan CEO, Tahap G).
  if p_depth = 'unit' and exists (
       select 1 from public.admin_scopes sc
        where sc.org_node_id <> p_unit and sc.org_node_id in (
          with recursive d as (select n.id from public.org_nodes n where n.parent_id = p_unit union select n.id from public.org_nodes n join d on n.parent_id = d.id) select id from d)) then
    raise exception 'Masih ada Super Admin turunan di unit ini. Cabut dulu penunjukannya sebelum menurunkan kedalaman.' using errcode = '22023';
  end if;

  update public.org_nodes set admin_depth = p_depth where id = p_unit;

  perform public.write_audit('Ubah', 'Organisasi', v_unit.name, 'Kedalaman Super Admin unit diubah.',
    jsonb_build_array(jsonb_build_object('field', 'Kedalaman', 'before', v_unit.admin_depth, 'after', p_depth)));
end;
$$;

revoke all on function public.admin_set_unit_admin_depth(uuid, text) from public, anon;
grant execute on function public.admin_set_unit_admin_depth(uuid, text) to authenticated;

commit;

-- =====================================================================
-- ROLLBACK (manual): kembalikan is_super_admin dan is_super_admin_reader ke 20261111000200 / 20261223000000, profiles_keep_super_admin ke
--   20261113000000, admin_list_users/admin_update_user/admin_set_user_active/admin_log_invite ke 20261114000000, admin_set_user_assignments ke
--   20261213000000, admin_save_node_position ke 20270104000000, admin_remove_node_position ke 20270103000000, can_view_meeting dan visible_people ke
--   20270106000000, kebijakan profiles_select_super_admin / assignments_select_admin / assignment_history_select_admin / org_nodes_insert_admin /
--   org_nodes_update_admin ke definisi awalnya; lalu begin; drop function public.admin_set_unit_admin_depth(uuid, text), public.admin_remove_node_admin(uuid),
--   public.admin_set_node_admin(uuid, uuid), public.can_view_admin_user(uuid), public.can_admin_user(uuid), public.node_has_scoped_admin(uuid),
--   public.can_admin_node(uuid), public.my_admin_nodes(), public.is_any_super_admin(), public.profiles_drop_admin_scope(); alter table public.org_nodes drop column admin_depth;
--   drop table public.admin_scopes; commit;
-- =====================================================================
