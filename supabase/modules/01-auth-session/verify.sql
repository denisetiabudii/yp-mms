-- =====================================================================
-- Verifikasi modul 01-auth-session (autentikasi, profil, sesi, pembatasan login). HANYA-BACA + uji perilaku yang selalu dibatalkan.
-- Prasyarat: migrasi modul ini sudah diterapkan. Dapat dijalankan sendiri. Keluaran: baris (module, kind, name, status, detail);
-- status PASS / FAIL / NOT VERIFIED. 'structure' = keberadaan dan konfigurasi objek; 'behavior' = aturan bisnis dijalankan nyata.
-- Uji perilaku memakai pengguna sementara pada sub-transaksi yang dibatalkan; tidak ada data uji yang tersimpan.
-- =====================================================================
-- >>> PREAMBLE (dihasilkan oleh scripts/db/modules.mjs dari _verify_preamble.sql; jangan disunting)
-- Pembantu verifikasi (tabel hasil sementara + fungsi pg_temp). Tidak menyentuh data bisnis. Idempoten.
create temp table if not exists verify_results (
  n serial primary key, module text not null, kind text not null, name text not null, status text not null, detail text
);

create or replace function pg_temp.vr_add(p_module text, p_kind text, p_name text, p_status text, p_detail text) returns void language sql as $$
  insert into verify_results (module, kind, name, status, detail) values (p_module, p_kind, p_name, p_status, p_detail)
$$;

create or replace function pg_temp.chk(p_module text, p_kind text, p_name text, p_ok boolean, p_detail text default '') returns void language sql as $$
  select pg_temp.vr_add(p_module, p_kind, p_name, case when coalesce(p_ok, false) then 'PASS' else 'FAIL' end, p_detail)
$$;

create or replace function pg_temp.nv(p_module text, p_kind text, p_name text, p_detail text) returns void language sql as $$
  select pg_temp.vr_add(p_module, p_kind, p_name, 'NOT VERIFIED', p_detail)
$$;

-- Evaluasi ekspresi boolean (teks SQL) -> PASS/FAIL; galat dicatat sebagai FAIL beserta pesannya.
create or replace function pg_temp.q(p_module text, p_kind text, p_name text, p_expr text) returns void language plpgsql as $$
declare v boolean;
begin
  execute 'select coalesce((' || p_expr || '), false)' into v;
  perform pg_temp.chk(p_module, p_kind, p_name, v, '');
exception when others then
  perform pg_temp.chk(p_module, p_kind, p_name, false, sqlstate || ': ' || sqlerrm);
end $$;

-- ---- Uji perilaku: dijalankan dalam sub-transaksi yang SELALU dibatalkan (tidak ada data uji yang tersimpan) ----
create or replace function pg_temp.bt_init() returns void language plpgsql as $$
begin
  create temp table if not exists bt_users (k text primary key, id uuid not null);
end $$;

-- Pengguna uji: akun + peran + (opsional) penugasan pada node berkode p_node_code dengan jabatan p_position.
create or replace function pg_temp.bt_user(p_key text, p_role text, p_node_code text default null, p_position text default null) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into auth.users (id, email, raw_user_meta_data) values (gen_random_uuid(), p_key || '@verify.invalid', jsonb_build_object('full_name', 'Uji ' || p_key)) returning id into v;
  update public.profiles set role = p_role::public.app_role where id = v;

  if p_node_code is not null then
    insert into public.user_assignments (user_id, org_node_id, position_id)
    select v, n.id, pos.id from public.org_nodes n, public.positions pos where n.code = p_node_code and pos.name = p_position;
  end if;

  insert into bt_users (k, id) values (p_key, v);

  return v;
end $$;

create or replace function pg_temp.bt_id(p_key text) returns uuid language plpgsql as $$
declare v uuid;
begin
  select id into v from bt_users where k = p_key;

  return v;
end $$;

-- Menjadi pengguna: klaim JWT seperti PostgREST + peran authenticated. iat di masa depan agar sesi tidak dianggap dicabut.
create or replace function pg_temp.bt_become(p_key text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', pg_temp.bt_id(p_key)::text, true);
  -- Seperti token Supabase: session_id (UUID) dan amr; tanpa keduanya sesi ditolak (migrasi 20261128000000).
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.bt_id(p_key), 'role', 'authenticated', 'iat', extract(epoch from now())::bigint + 600,
    'session_id', md5('sesi' || p_key)::uuid,
    'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint + 600)))::text, true);
  set local role authenticated;
end $$;

-- Jalankan satu pernyataan sebagai pengguna; kembalikan SQLSTATE galat ('' bila sukses).
create or replace function pg_temp.bt_try(p_key text, p_sql text) returns text language plpgsql as $$
declare v_state text := '';
begin
  perform pg_temp.bt_become(p_key);
  begin
    execute p_sql;
  exception when others then
    v_state := sqlstate;
  end;
  reset role;

  return v_state;
end $$;

-- Jalankan kueri skalar (bigint) sebagai pengguna.
create or replace function pg_temp.bt_scalar(p_key text, p_sql text) returns bigint language plpgsql as $$
declare v bigint;
begin
  perform pg_temp.bt_become(p_key);
  execute p_sql into v;
  reset role;

  return v;
exception when others then
  reset role;
  raise;
end $$;

create or replace function pg_temp.bt_r(p_res jsonb, p_name text, p_ok boolean, p_detail text default '') returns jsonb language sql as $$
  select p_res || jsonb_build_array(jsonb_build_object('name', p_name, 'ok', coalesce(p_ok, false), 'detail', p_detail))
$$;

-- Jalankan fungsi suite (pg_temp.<nama>() mengembalikan jsonb hasil) dalam sub-transaksi yang dibatalkan.
create or replace function pg_temp.bt_run(p_module text, p_fn text) returns void language plpgsql as $$
declare v_res jsonb; v_detail text; r jsonb;
begin
  if to_regclass('auth.users') is null or not exists (select 1 from pg_roles where rolname = 'authenticated') then
    perform pg_temp.nv(p_module, 'behavior', 'uji perilaku', 'Membutuhkan skema auth.users dan peran authenticated (khusus penyedia); tidak tersedia di database ini.');

    return;
  end if;

  begin
    perform pg_temp.bt_init();
    execute 'select ' || p_fn || '()' into v_res;
    raise exception using errcode = 'YP001', message = 'bt-rollback', detail = v_res::text;
  exception
    when sqlstate 'YP001' then
      get stacked diagnostics v_detail = pg_exception_detail;
      v_res := v_detail::jsonb;
    when others then
      v_res := jsonb_build_array(jsonb_build_object('name', 'suite terhenti', 'ok', false, 'detail', sqlstate || ': ' || sqlerrm));
  end;

  for r in select * from jsonb_array_elements(v_res) loop
    perform pg_temp.chk(p_module, 'behavior', r ->> 'name', (r ->> 'ok')::boolean, coalesce(r ->> 'detail', ''));
  end loop;
end $$;
-- <<< PREAMBLE

-- ---- Struktur ----
select pg_temp.q('01-auth-session', 'structure', 'tabel profiles ada', $$ to_regclass('public.profiles') is not null $$);
select pg_temp.q('01-auth-session', 'structure', 'tabel login_attempts ada', $$ to_regclass('public.login_attempts') is not null $$);
select pg_temp.q('01-auth-session', 'structure', 'enum app_role memuat 8 peran', $$ (select array_agg(enumlabel::text order by enumsortorder) from pg_enum where enumtypid = 'public.app_role'::regtype) = array['super_admin','ceo','direktur_unit','manager','kepala_divisi','notulis','staff','pimpinan_rapat'] $$);
select pg_temp.q('01-auth-session', 'structure', 'kolom profiles: id, full_name, employee_no, role, is_active, session_revoked_at', $$ (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name in ('id','full_name','employee_no','role','is_active','session_revoked_at')) = 6 $$);
select pg_temp.q('01-auth-session', 'structure', 'RLS aktif pada profiles dan login_attempts', $$ (select bool_and(relrowsecurity) from pg_class where oid in ('public.profiles'::regclass, 'public.login_attempts'::regclass)) $$);
select pg_temp.q('01-auth-session', 'structure', 'kebijakan profiles: select_own, select_super_admin, update_own', $$ (select count(*) from pg_policies where schemaname = 'public' and tablename = 'profiles' and policyname in ('profiles_select_own','profiles_select_super_admin','profiles_update_own')) = 3 $$);
select pg_temp.q('01-auth-session', 'structure', 'login_attempts tanpa kebijakan (tidak ada akses lewat API)', $$ not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'login_attempts') $$);
select pg_temp.q('01-auth-session', 'structure', 'fungsi sesi dan login ada', $$ to_regprocedure('public.is_session_valid()') is not null and to_regprocedure('public.is_super_admin()') is not null and to_regprocedure('public.handle_new_user()') is not null and to_regprocedure('public.login_attempt_status(text)') is not null and to_regprocedure('public.login_attempt_fail(text,integer,integer,integer)') is not null and to_regprocedure('public.login_attempt_reset(text)') is not null $$);
select pg_temp.q('01-auth-session', 'structure', 'trigger profil: updated_at, akhiri sesi saat berubah', $$ (select count(*) from pg_trigger where tgrelid = 'public.profiles'::regclass and tgname in ('profiles_set_updated_at','profiles_end_sessions')) = 2 $$);
select pg_temp.q('01-auth-session', 'structure', 'trigger pembuatan profil pada auth.users', $$ exists (select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'auth' and c.relname = 'users' and t.tgname = 'on_auth_user_created') $$);
select pg_temp.q('01-auth-session', 'structure', 'anon tidak punya hak apa pun pada profiles/login_attempts', $$ not has_table_privilege('anon', 'public.profiles', 'select') and not has_table_privilege('anon', 'public.login_attempts', 'select') $$);
select pg_temp.q('01-auth-session', 'structure', 'authenticated hanya boleh mengubah kolom full_name (bukan role/is_active)', $$ has_column_privilege('authenticated', 'public.profiles', 'full_name', 'update') and not has_column_privilege('authenticated', 'public.profiles', 'role', 'update') and not has_column_privilege('authenticated', 'public.profiles', 'is_active', 'update') $$);
select pg_temp.q('01-auth-session', 'structure', 'is_session_valid: authenticated boleh, anon tidak', $$ has_function_privilege('authenticated', 'public.is_session_valid()', 'execute') and not has_function_privilege('anon', 'public.is_session_valid()', 'execute') $$);
select pg_temp.q('01-auth-session', 'structure', 'fungsi login_attempt_* dan handle_new_user tidak dapat dipanggil klien', $$ not has_function_privilege('authenticated', 'public.login_attempt_fail(text,integer,integer,integer)', 'execute') and not has_function_privilege('authenticated', 'public.login_attempt_status(text)', 'execute') and not has_function_privilege('authenticated', 'public.handle_new_user()', 'execute') $$);
select pg_temp.q('01-auth-session', 'structure', 'semua fungsi SECURITY DEFINER bermodul ini memakai search_path kosong', $$ not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.proname in ('is_session_valid','is_super_admin','handle_new_user','login_attempt_status','login_attempt_fail','login_attempt_reset') and not coalesce(p.proconfig @> array['search_path=""'], false)) $$);

-- ---- Perilaku ----
create or replace function pg_temp.suite_auth() returns jsonb language plpgsql as $suite$
declare
  r jsonb := '[]'; v_id uuid; v_role text; v_active boolean; v_n bigint; v_state text; v_a int; v_b int; v_c int;
begin
  -- profil dibuat otomatis untuk akun baru (staf, aktif)
  v_id := gen_random_uuid();
  insert into auth.users (id, email, raw_user_meta_data) values (v_id, 'baru@verify.invalid', '{"full_name":"Akun Baru"}');
  select role::text, is_active into v_role, v_active from public.profiles where id = v_id;
  r := pg_temp.bt_r(r, 'akun baru otomatis punya profil: peran staff dan aktif', v_role = 'staff' and v_active, coalesce(v_role, 'tanpa profil'));

  perform pg_temp.bt_user('u1', 'staff');
  perform pg_temp.bt_user('u2', 'staff');

  -- sesi: valid dengan token baru; ditolak bila token terbit sebelum sesi dicabut; ditolak untuk akun nonaktif
  v_n := pg_temp.bt_scalar('u1', 'select case when public.is_session_valid() then 1 else 0 end');
  r := pg_temp.bt_r(r, 'sesi valid untuk akun aktif dengan token baru', v_n = 1, v_n::text);

  -- admin mengubah profil (bukan pemilik): sesi lama dicabut
  perform set_config('request.jwt.claim.sub', '', true);
  update public.profiles set full_name = 'Diubah Admin' where id = pg_temp.bt_id('u1');
  perform set_config('request.jwt.claim.sub', pg_temp.bt_id('u1')::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.bt_id('u1'), 'role', 'authenticated', 'iat', extract(epoch from now())::bigint - 3600)::text, true);
  set local role authenticated;
  v_a := case when public.is_session_valid() then 1 else 0 end;
  reset role;
  r := pg_temp.bt_r(r, 'token terbit sebelum pencabutan sesi ditolak', v_a = 0, v_a::text);

  update public.profiles set is_active = false where id = pg_temp.bt_id('u1');
  v_n := pg_temp.bt_scalar('u1', 'select case when public.is_session_valid() then 1 else 0 end');
  r := pg_temp.bt_r(r, 'akun nonaktif: sesi ditolak walau token baru', v_n = 0, v_n::text);
  update public.profiles set is_active = true where id = pg_temp.bt_id('u1');

  -- pengguna tidak dapat menaikkan perannya; boleh mengubah nama sendiri
  v_state := pg_temp.bt_try('u2', format('update public.profiles set role = ''super_admin'' where id = %L', pg_temp.bt_id('u2')));
  r := pg_temp.bt_r(r, 'pengguna tidak dapat mengubah perannya sendiri (42501)', v_state = '42501', v_state);
  v_state := pg_temp.bt_try('u2', format('update public.profiles set full_name = ''Nama Baru'' where id = %L', pg_temp.bt_id('u2')));
  r := pg_temp.bt_r(r, 'pengguna boleh mengubah nama sendiri', v_state = '', v_state);
  select role::text into v_role from public.profiles where id = pg_temp.bt_id('u2');
  r := pg_temp.bt_r(r, 'peran tetap staff setelah percobaan eskalasi', v_role = 'staff', v_role);

  -- profil orang lain tidak terbaca
  v_n := pg_temp.bt_scalar('u2', format('select count(*) from public.profiles where id = %L', pg_temp.bt_id('u1')));
  r := pg_temp.bt_r(r, 'pengguna tidak dapat membaca profil orang lain', v_n = 0, v_n::text);

  -- pembatasan login: 3 gagal -> terkunci; status; reset
  v_a := public.login_attempt_fail('verify-key', 3, 15, 15);
  v_b := public.login_attempt_fail('verify-key', 3, 15, 15);
  v_c := public.login_attempt_fail('verify-key', 3, 15, 15);
  r := pg_temp.bt_r(r, 'percobaan 1 dan 2 belum mengunci, ke-3 mengunci 15 menit', v_a = 0 and v_b = 0 and v_c = 900, v_a || '/' || v_b || '/' || v_c);
  r := pg_temp.bt_r(r, 'status menunjukkan sisa kunci', public.login_attempt_status('verify-key') > 0, public.login_attempt_status('verify-key')::text);
  perform public.login_attempt_reset('verify-key');
  r := pg_temp.bt_r(r, 'login berhasil mereset hitungan', public.login_attempt_status('verify-key') = 0, '');

  -- klien tidak dapat memanggil fungsi pembatasan login
  v_state := pg_temp.bt_try('u2', 'select public.login_attempt_status(''x'')');
  r := pg_temp.bt_r(r, 'authenticated tidak dapat memanggil login_attempt_status (42501)', v_state = '42501', v_state);

  -- anon tidak dapat memeriksa sesi
  set local role anon;
  begin
    perform public.is_session_valid();
    v_state := '';
  exception when others then
    v_state := sqlstate;
  end;
  reset role;
  r := pg_temp.bt_r(r, 'anon tidak dapat memanggil is_session_valid (42501)', v_state = '42501', v_state);

  return r;
end
$suite$;

select pg_temp.bt_run('01-auth-session', 'pg_temp.suite_auth');

-- @module-report-begin
select module, kind, name, status, detail from verify_results where module = '01-auth-session' order by n;
-- @module-report-end
