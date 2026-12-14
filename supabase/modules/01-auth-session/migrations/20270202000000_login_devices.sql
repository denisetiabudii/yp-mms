-- =====================================================================
-- Daftar perangkat yang sedang masuk (Akun Saya). Perangkat, sistem, peramban, dan lokasi perkiraan berasal dari konteks bertanda
-- tangan server (audit_request_context, 20261211000000); tidak ada alamat IP yang disimpan. Setiap orang hanya melihat miliknya.
-- Prasyarat: 20261128000000 (identitas sesi), 20261211000000, 20270105000000 (session_max_hours).
-- =====================================================================

begin;

create table public.login_devices (
  session_id text primary key,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  context    jsonb,
  started    bigint not null,
  created_at timestamptz not null default now()
);

create index login_devices_user on public.login_devices (user_id);

alter table public.login_devices enable row level security;
-- Tanpa kebijakan dan tanpa hak: hanya lewat fungsi di bawah.
revoke all on public.login_devices from public, anon, authenticated;

create function public.session_register()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session text := public.session_claim_id();
  v_started bigint := public.session_started_at();
begin
  if not public.is_session_valid() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  -- Catatan sesi yang sudah melewati batas umur dibuang.
  delete from public.login_devices d
   where d.user_id = (select auth.uid()) and extract(epoch from now()) - d.started > public.session_max_hours() * 3600;

  insert into public.login_devices (session_id, user_id, context, started)
  values (v_session, (select auth.uid()), public.audit_request_context(), v_started)
  on conflict (session_id) do update set context = coalesce(public.login_devices.context, excluded.context);
end;
$$;

revoke all on function public.session_register() from public, anon;
grant execute on function public.session_register() to authenticated;

create function public.my_devices()
returns table (session_id text, context jsonb, signed_in_at timestamptz, is_current boolean)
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
    select d.session_id, d.context, to_timestamp(d.started), d.session_id = public.session_claim_id()
      from public.login_devices d
      join public.profiles p on p.id = d.user_id
     where d.user_id = (select auth.uid())
       and extract(epoch from now()) - d.started <= public.session_max_hours() * 3600
       and (p.session_revoked_at is null or d.started > floor(extract(epoch from p.session_revoked_at))::bigint)
       and not exists (select 1 from public.ended_sessions e where e.session_id = d.session_id)
       and not exists (
         select 1 from public.session_cutoffs c
          where c.user_id = d.user_id and c.kept_session is distinct from d.session_id and d.started <= floor(extract(epoch from c.others_before))::bigint
       )
     order by (d.session_id = public.session_claim_id()) desc, d.started desc;
end;
$$;

revoke all on function public.my_devices() from public, anon;
grant execute on function public.my_devices() to authenticated;

create function public.my_device_end(p_session text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_session_valid() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.login_devices d where d.session_id = p_session and d.user_id = (select auth.uid())) then
    raise exception 'Perangkat tidak ditemukan.' using errcode = 'P0002';
  end if;

  insert into public.ended_sessions (session_id, user_id) values (p_session, (select auth.uid())) on conflict (session_id) do nothing;
end;
$$;

revoke all on function public.my_device_end(text) from public, anon;
grant execute on function public.my_device_end(text) to authenticated;

commit;

-- =====================================================================
-- ROLLBACK (manual): drop function public.my_device_end(text), public.my_devices(), public.session_register(); drop table public.login_devices;
-- =====================================================================
