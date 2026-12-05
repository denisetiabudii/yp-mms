-- =====================================================================
-- YP-MMS — pencabutan sesi berlaku seketika
-- Prasyarat: 20261111000200 (is_session_valid), 20261114000000 (write_audit).
--
-- Masalah: "Keluar dari perangkat lain" hanya menghentikan perpanjangan sesi. Token yang sudah terbit tetap membaca dan
-- menulis data sampai kedaluwarsa, karena database tidak tahu sesinya dicabut.
--
-- Rancangan:
--   * Identitas sesi = klaim session_id (UUID). Waktu MULAI sesi = waktu autentikasi tertua pada klaim amr, tidak
--     termasuk entri token_refresh. iat TIDAK PERNAH dipakai (berubah setiap token diperbarui).
--   * GAGAL-TERTUTUP: tanpa session_id yang sah, atau tanpa amr yang sah, sesi tidak berlaku. amr bersifat opsional
--     menurut dokumentasi Supabase; bila suatu saat tidak dikirim, akses ditolak, bukan dibiarkan.
--   * ended_sessions: sesi yang keluar dari perangkatnya sendiri. session_cutoffs: "keluar dari perangkat lain" (semua
--     sesi yang mulai pada atau sebelum saat itu ditolak, kecuali sesi yang meminta). Keduanya hanya ditulis fungsi.
--   * is_session_valid() tetap satu-satunya gerbang; pembantu keaktifan memakainya juga.
--   * Tidak membaca atau mengubah tabel internal Supabase Auth.
-- Diketahui: keluar langsung lewat API Auth di luar aplikasi tidak tercatat di sini.
-- =====================================================================

begin;

create table public.ended_sessions (
  session_id text primary key,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  ended_at   timestamptz not null default now()
);

create table public.session_cutoffs (
  user_id       uuid primary key references public.profiles (id) on delete cascade,
  others_before timestamptz not null,
  kept_session  text not null
);

alter table public.ended_sessions enable row level security;
alter table public.session_cutoffs enable row level security;
-- Tanpa kebijakan dan tanpa hak: klien tidak dapat membaca maupun menulis.
revoke all on public.ended_sessions, public.session_cutoffs from public, anon, authenticated;

-- Identitas sesi dari token; NULL bila tidak ada atau bukan UUID.
create function public.session_claim_id()
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when jsonb_typeof(auth.jwt() -> 'session_id') = 'string'
     and (auth.jwt() ->> 'session_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then auth.jwt() ->> 'session_id'
  end;
$$;

-- Saat sesi diautentikasi (detik epoch); NULL bila amr tidak ada, bukan daftar, hanya berisi token_refresh, atau ada
-- entri autentikasi tanpa timestamp angka positif. CASE bertingkat: urutan evaluasi AND tidak dijamin.
create function public.session_started_at()
returns bigint
language sql
stable
set search_path = ''
as $$
  with entries as (
    select e
      from jsonb_array_elements(case when jsonb_typeof(auth.jwt() -> 'amr') = 'array' then auth.jwt() -> 'amr' else '[]'::jsonb end) as e
     where coalesce(e ->> 'method', '') <> 'token_refresh'
  ), checked as (
    select case
             when jsonb_typeof(e) = 'object' then
               case when jsonb_typeof(e -> 'timestamp') = 'number' then (e ->> 'timestamp')::numeric end
           end as at
      from entries
  )
  select case when count(*) > 0 and count(*) = count(at) and min(at) > 0 then floor(min(at))::bigint end
    from checked;
$$;

revoke all on function public.session_claim_id() from public, anon, authenticated;
revoke all on function public.session_started_at() from public, anon, authenticated;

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

-- Pembantu keaktifan kini mensyaratkan sesi yang sah, sehingga tidak ada jalur samping.
create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_session_valid();
$$;

create or replace function public.my_role()
returns public.app_role
language sql
stable
security definer
set search_path = ''
as $$
  select p.role from public.profiles p where p.id = (select auth.uid()) and public.is_session_valid();
$$;

create or replace function public.my_org_scope()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  with recursive scope as (
    select a.org_node_id as id
      from public.user_assignments a
     where a.user_id = (select auth.uid()) and public.is_session_valid()
    union
    select n.id
      from public.org_nodes n
      join scope s on n.parent_id = s.id
  )
  select id from scope;
$$;

-- Keluar dari perangkat lain: semua sesi lain milik pemanggil ditolak seketika.
create function public.session_revoke_others()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := (select auth.uid());
  v_session text := public.session_claim_id();
begin
  -- is_session_valid() sudah mensyaratkan session_id yang sah.
  if v_uid is null or not public.is_session_valid() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  insert into public.session_cutoffs (user_id, others_before, kept_session)
  values (v_uid, now(), v_session)
  on conflict (user_id) do update set others_before = excluded.others_before, kept_session = excluded.kept_session;

  perform public.write_audit('Cabut sesi', 'Akun', (select p.full_name from public.profiles p where p.id = v_uid), 'Sesi di perangkat lain diakhiri.');
end;
$$;

-- Keluar dari perangkat ini: token sesi ini tidak berlaku lagi. Hanya dapat menyangkut sesi milik pemanggil.
create function public.session_end_current()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := (select auth.uid());
  v_session text := public.session_claim_id();
begin
  if v_uid is null or v_session is null or not exists (select 1 from public.profiles p where p.id = v_uid) then
    return;
  end if;

  insert into public.ended_sessions (session_id, user_id) values (v_session, v_uid) on conflict (session_id) do nothing;
end;
$$;

revoke all on function public.session_revoke_others() from public, anon;
revoke all on function public.session_end_current() from public, anon;
grant execute on function public.session_revoke_others() to authenticated;
grant execute on function public.session_end_current() to authenticated;

commit;

-- =====================================================================
-- ROLLBACK MANUAL (hanya bila diminta): jalankan ulang is_session_valid() dari 20261111000200, is_active_user(),
-- my_role(), my_org_scope() dari definisi sebelumnya, lalu
--   drop function public.session_revoke_others(), public.session_end_current(), public.session_started_at(), public.session_claim_id();
--   drop table public.ended_sessions, public.session_cutoffs;
-- =====================================================================
