-- =====================================================================
-- Gerbang kata sandi akun undangan (temuan pemilik 2026-12-13). Layanan masuk (GoTrue) mengisi kata sandi ACAK SEMENTARA begitu tautan undangan diklik, sehingga
-- my_password_set() lama (hanya memeriksa hash terisi) menjawab "sudah" dan pengguna masuk ke aplikasi tanpa pernah membuat kata sandi. Kini akun undangan ditandai
-- "menunggu kata sandi" sejak diundang; tanda hilang hanya saat hash yang SUDAH ADA diganti (pengguna menyimpan kata sandinya sendiri). Selama bertanda,
-- is_session_valid() menolak, jadi seluruh data tertutup di database, bukan hanya di halaman.
-- =====================================================================

begin;

create table public.account_password_pending (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.account_password_pending enable row level security;
revoke all on public.account_password_pending from public, anon, authenticated;

create function public.account_password_pending_track()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and coalesce(old.encrypted_password, '') <> '' and new.encrypted_password is distinct from old.encrypted_password then
    delete from public.account_password_pending w where w.user_id = new.id;
  elsif new.invited_at is not null and new.email_confirmed_at is null and coalesce(new.encrypted_password, '') = ''
        and (tg_op = 'INSERT' or old.invited_at is distinct from new.invited_at) then
    insert into public.account_password_pending (user_id) values (new.id) on conflict (user_id) do nothing;
  end if;

  return null;
end;
$$;

revoke all on function public.account_password_pending_track() from public, anon, authenticated;

create trigger account_password_pending_track
  after insert or update of invited_at, encrypted_password on auth.users
  for each row execute function public.account_password_pending_track();

-- Akun undangan yang ada: tertahan bila belum ada catatan pernah mengatur kata sandinya sendiri (paling buruk ia diminta membuatnya sekali lagi).
insert into public.account_password_pending (user_id)
select u.id
  from auth.users u
  join public.profiles p on p.id = u.id
 where u.invited_at is not null
   and not exists (select 1 from public.audit_logs a where a.actor_id = u.id and a.action in ('Sandi diatur', 'Sandi direset', 'Sandi diubah'));

create or replace function public.my_password_set()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from auth.users u
     where u.id = (select auth.uid())
       and u.encrypted_password is not null
       and u.encrypted_password <> ''
       and not exists (select 1 from public.account_password_pending w where w.user_id = u.id)
  );
$$;

create or replace function public.is_session_valid()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select p.is_active
         -- Gagal-tertutup: sesi harus dikenal dan waktu mulainya sah.
         and s.id is not null
         and s.started is not null
         -- Perubahan profil oleh admin (termasuk nonaktif lalu aktif lagi) memutus semua sesi sebelumnya.
         and (p.session_revoked_at is null
              or s.started > floor(extract(epoch from p.session_revoked_at))::bigint)
         -- Batas umur sesi (jam sejak masuk, bukan sejak token diperbarui): sesudahnya wajib masuk lagi (migrasi 20270105000000).
         and extract(epoch from now()) - s.started <= public.session_max_hours() * 3600
         -- Akun undangan yang belum membuat kata sandinya sendiri (migrasi 20270122000000).
         and not exists (select 1 from public.account_password_pending w where w.user_id = p.id)
         -- Sesi yang sudah keluar.
         and not exists (select 1 from public.ended_sessions e where e.session_id = s.id)
         -- Dikeluarkan oleh "keluar dari perangkat lain".
         and not exists (
           select 1 from public.session_cutoffs c
            where c.user_id = p.id
              and c.kept_session is distinct from s.id
              and s.started <= floor(extract(epoch from c.others_before))::bigint
         )
      from public.profiles p
     cross join (select public.session_claim_id() as id, public.session_started_at() as started) as s
      where p.id = (select auth.uid())
    ),
    false
  );
$$;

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
     where public.can_view_admin_user(p.id)
     order by p.full_name;
end;
$$;

commit;

-- =====================================================================
-- ROLLBACK (manual): jalankan ulang my_password_set (20261114000000), is_session_valid (20270105000000), admin_list_users (20270107000000); lalu
--   begin; drop trigger account_password_pending_track on auth.users; drop function public.account_password_pending_track();
--   drop table public.account_password_pending; commit;
-- =====================================================================
