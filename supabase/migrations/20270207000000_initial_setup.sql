-- =====================================================================
-- Pemasangan awal (2026-12-15). Pada database yang baru, Super Admin yang dibuat DBA diwajibkan mengangkat CEO pertama.
-- Pengangkatan itu SATU-SATUNYA perubahan hak akses tanpa persetujuan, dan hanya bila: belum pernah ada CEO, pemanggil Super
-- Admin Grup, dan tidak ada akun lain selain calon CEO. Sekali ada CEO (lewat jalan apa pun), tanda "selesai" tersimpan permanen
-- di tabel yang tidak dapat dibaca atau diubah klien.
-- Prasyarat: 20270103000000 (jabatan per node), 20270104000000 (role mengikuti jabatan).
-- =====================================================================

begin;

create table public.system_setup (
  id           boolean primary key default true check (id),
  completed_at timestamptz not null default now(),
  ceo_id       uuid
);

comment on table public.system_setup is 'Tanda pemasangan awal selesai (CEO pertama sudah ada). Satu baris, tidak pernah dihapus aplikasi.';

alter table public.system_setup enable row level security;
revoke all on public.system_setup from public, anon, authenticated;

-- Database yang sudah dipakai: pemasangan dianggap selesai.
insert into public.system_setup (ceo_id)
select p.id from public.profiles p where p.role = 'ceo' order by p.is_active desc limit 1
on conflict (id) do nothing;

create function public.system_setup_mark()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.role = 'ceo' then
    insert into public.system_setup (ceo_id) values (new.id) on conflict (id) do nothing;
  end if;

  return null;
end;
$$;

revoke all on function public.system_setup_mark() from public, anon, authenticated;

create trigger profiles_system_setup_mark
  after insert or update of role on public.profiles
  for each row execute function public.system_setup_mark();

-- Keadaan pemasangan bagi pemanggil. required = halaman pengangkatan CEO wajib ditampilkan; pending_* = akun calon yang sudah dibuat.
create function public.initial_setup_state()
returns table (required boolean, pending_id uuid, pending_email text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_others integer;
begin
  if not public.is_super_admin() or not public.is_session_valid()
     or exists (select 1 from public.system_setup)
     or exists (select 1 from public.profiles p where p.role = 'ceo') then
    return query select false, null::uuid, null::text;
    return;
  end if;

  select count(*) into v_others from public.profiles p where p.id <> v_uid;

  if v_others = 0 then
    return query select true, null::uuid, null::text;
  elsif v_others = 1 and exists (
    select 1 from public.profiles p
     where p.id <> v_uid and p.role = 'staff' and p.is_active
       and not exists (select 1 from public.user_assignments ua where ua.user_id = p.id)
  ) then
    return query select true, p.id, u.email::text from public.profiles p join auth.users u on u.id = p.id where p.id <> v_uid;
  else
    return query select false, null::uuid, null::text;
  end if;
end;
$$;

revoke all on function public.initial_setup_state() from public, anon;
grant execute on function public.initial_setup_state() to authenticated;

create function public.initial_setup_appoint_ceo(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s          record;
  v_node     uuid;
  v_position uuid;
  v_name     text;
begin
  perform pg_advisory_xact_lock(hashtext('yp_initial_setup'));
  select * into s from public.initial_setup_state();

  if not s.required or p_user is null or s.pending_id is distinct from p_user then
    raise exception 'Pemasangan awal tidak berlaku untuk tindakan ini.' using errcode = '42501';
  end if;

  select np.org_node_id, np.position_id into v_node, v_position
    from public.node_positions np
    join public.org_nodes n on n.id = np.org_node_id
    join public.positions pos on pos.id = np.position_id
   where n.kind = 'grup' and np.app_role = 'ceo'
   order by (pos.name = 'CEO') desc
   limit 1;

  if v_node is null then
    raise exception 'Jabatan CEO belum tersedia di tingkat grup.' using errcode = '22023';
  end if;

  insert into public.user_assignments (user_id, org_node_id, position_id) values (p_user, v_node, v_position);

  select p.full_name into v_name from public.profiles p where p.id = p_user and p.role = 'ceo';

  if v_name is null then
    raise exception 'Peran CEO gagal ditetapkan.' using errcode = '22023';
  end if;

  perform public.write_audit('Ubah role', 'Pengguna', v_name, 'Pemasangan awal: CEO pertama diangkat tanpa persetujuan.');
end;
$$;

revoke all on function public.initial_setup_appoint_ceo(uuid) from public, anon;
grant execute on function public.initial_setup_appoint_ceo(uuid) to authenticated;

commit;

-- =====================================================================
-- ROLLBACK (manual): drop function public.initial_setup_appoint_ceo(uuid), public.initial_setup_state();
--   drop trigger profiles_system_setup_mark on public.profiles; drop function public.system_setup_mark(); drop table public.system_setup;
-- =====================================================================
