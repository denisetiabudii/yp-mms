-- =====================================================================
-- Hapus akun yang punya riwayat (keputusan pemilik 2026-12-13): tidak ditolak total. Pekerjaan yang masih berjalan diselesaikan atau diserahkan dulu
-- (akunnya dapat diminta melakukannya); sesudah itu akun DIARSIPKAN: login dan email dicabut permanen (email dapat diundang lagi), hilang dari daftar
-- pengguna, tetapi namanya tetap tertulis pada rapat, notulen, dan tugas lama. Akun tanpa riwayat tetap dihapus penuh.
-- =====================================================================

begin;

alter table public.profiles add column archived_at timestamptz;

-- Pekerjaan yang masih berjalan atas nama sebuah akun. Hanya jumlah dan jenis: Super Admin tidak memperoleh judul rapat atau isinya.
create function public.account_open_work(p_user uuid)
returns table (kind text, total integer)
language sql
stable
security definer
set search_path = ''
as $$
  select x.kind, x.total from (
    select 'rapat dipimpin' as kind, count(*)::integer as total from public.meetings m
     where m.leader_id = p_user and m.deleted_at is null and m.status in ('dijadwalkan', 'berlangsung')
    union all
    select 'rapat ditanggungjawabi', count(*)::integer from public.meeting_managers mm join public.meetings m on m.id = mm.meeting_id
     where mm.user_id = p_user and mm.is_primary and m.deleted_at is null and m.status in ('dijadwalkan', 'berlangsung')
    union all
    select 'tindak lanjut sebagai PIC', count(*)::integer from public.action_items a where a.pic_id = p_user and a.status not in ('selesai', 'dibatalkan')
    union all
    select 'tindak lanjut sebagai pemverifikasi', count(*)::integer from public.action_items a where a.verifier_id = p_user and a.status not in ('selesai', 'dibatalkan')
  ) x
  where x.total > 0;
$$;

revoke all on function public.account_open_work(uuid) from public, anon, authenticated;

create function public.admin_account_open_work(p_user uuid)
returns table (kind text, total integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  return query select * from public.account_open_work(p_user);
end;
$$;

create function public.admin_ask_handover(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_list text;
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  select string_agg(w.total || ' ' || w.kind, ', ') into v_list from public.account_open_work(p_user) w;
  if v_list is null then
    raise exception 'Tidak ada pekerjaan yang masih berjalan pada akun ini.' using errcode = '22023';
  end if;

  perform public.notify_request(array[p_user], 'Akun Anda akan dihapus. Selesaikan atau serahkan lebih dulu: ' || v_list || '.');
  perform public.write_audit('Minta serah terima', 'Pengguna', (select p.full_name from public.profiles p where p.id = p_user), 'Diminta menyelesaikan atau menyerahkan: ' || v_list || '.');
end;
$$;

revoke all on function public.admin_account_open_work(uuid), public.admin_ask_handover(uuid) from public, anon;
grant execute on function public.admin_account_open_work(uuid), public.admin_ask_handover(uuid) to authenticated;

drop function public.admin_delete_user(uuid);
-- true = diarsipkan (punya riwayat), false = dihapus penuh.
create function public.admin_delete_user(p_user uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email    text;
  v_name     text;
  v_role     public.app_role;
  v_open     text;
  v_archived boolean := false;
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  if p_user = (select auth.uid()) then
    raise exception 'Anda tidak dapat menghapus akun sendiri.';
  end if;

  select u.email::text into v_email from auth.users u where u.id = p_user;
  select p.full_name, p.role into v_name, v_role from public.profiles p where p.id = p_user and p.archived_at is null;

  if v_name is null then
    raise exception 'Pengguna tidak ditemukan.';
  end if;

  -- Diperiksa sebelum persetujuan agar persetujuan tidak terpakai sia-sia.
  select string_agg(w.total || ' ' || w.kind, ', ') into v_open from public.account_open_work(p_user) w;
  if v_open is not null then
    raise exception 'Selesaikan atau serahkan dulu: %.', v_open using errcode = 'YP409';
  end if;

  perform public.require_admin_approval('hapus_akun', jsonb_build_object('user', p_user));

  begin
    delete from auth.users where id = p_user;
  exception when foreign_key_violation or restrict_violation then
    v_archived := true;
  end;

  if v_archived then
    update public.profiles set is_active = false, archived_at = now() where id = p_user;
    delete from public.user_assignments where user_id = p_user;
    delete from public.admin_scopes where user_id = p_user;
    delete from public.audit_viewers where user_id = p_user;
    delete from public.approval_delegates where user_id = p_user;
    delete from public.approval_unit_delegates where user_id = p_user;
    delete from public.meeting_access where user_id = p_user;
    update auth.users set email = 'arsip+' || p_user::text || '@arsip.invalid', encrypted_password = '' where id = p_user;
    -- Tabel milik layanan masuk (tidak ada di lingkungan uji): hapus identitas dan sesi agar email lama bebas.
    if to_regclass('auth.identities') is not null then
      execute 'delete from auth.identities where user_id = $1' using p_user;
    end if;
    delete from auth.sessions where user_id = p_user;
  end if;

  perform public.write_audit(
    'Hapus', 'Pengguna', v_name,
    case when v_archived then 'Akun diarsipkan (riwayat dipertahankan): ' else 'Akun dihapus permanen: ' end || coalesce(v_email, '(tanpa email)'),
    jsonb_build_array(
      jsonb_build_object('field', 'Email', 'before', v_email),
      jsonb_build_object('field', 'Role',  'before', v_role::text)
    )
  );

  return v_archived;
end;
$$;

revoke all on function public.admin_delete_user(uuid) from public, anon;
grant execute on function public.admin_delete_user(uuid) to authenticated;

-- Akun arsip tidak dapat diaktifkan lagi.
create function public.profiles_archived_stays()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.archived_at is not null and (new.is_active or new.archived_at is null) then
    raise exception 'Akun arsip tidak dapat diaktifkan kembali. Undang ulang emailnya sebagai akun baru.' using errcode = '22023';
  end if;
  return new;
end;
$$;

revoke all on function public.profiles_archived_stays() from public, anon, authenticated;

create trigger profiles_archived_stays before update on public.profiles
  for each row execute function public.profiles_archived_stays();

-- Akun arsip tidak tampil di daftar pengguna.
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
           (u.encrypted_password is not null and u.encrypted_password <> ''
              and not exists (select 1 from public.account_password_pending w where w.user_id = u.id))
      from public.profiles p
      join auth.users u on u.id = p.id
     where public.can_view_admin_user(p.id) and p.archived_at is null
     order by p.full_name;
end;
$$;

commit;

-- =====================================================================
-- ROLLBACK (manual): jalankan ulang admin_delete_user (20270109000000; drop dulu) dan admin_list_users (20270122000000); lalu begin; drop trigger profiles_archived_stays on public.profiles;
--   drop function public.profiles_archived_stays(), public.admin_ask_handover(uuid), public.admin_account_open_work(uuid), public.account_open_work(uuid); alter table public.profiles drop column archived_at; commit;
-- =====================================================================
