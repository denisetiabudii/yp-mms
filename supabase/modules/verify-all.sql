-- DIHASILKAN oleh scripts/db/modules.mjs (verify-all). Jangan disunting; sunting verify.sql tiap modul lalu jalankan `npm run db:sync`.
-- Urutan: 00-platform -> 01-auth-session -> 02-organization -> 03-user-management -> 04-audit-security -> 05-meetings -> 06-minutes-approval -> 08-notifications -> 07-decisions-actions -> 09-archive-retention -> 10-reporting-dashboards

-- ===== 00-platform =====
-- =====================================================================
-- Verifikasi modul 00-platform: kontrak platform yang dibutuhkan semua migrasi (peran, skema auth, auth.uid/auth.jwt).
-- Di Supabase kontrak ini disediakan penyedia; pada PostgreSQL biasa terapkan 00-platform/shim.sql terlebih dahulu.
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

select pg_temp.q('00-platform', 'structure', 'peran anon, authenticated, service_role ada', $$ (select count(*) from pg_roles where rolname in ('anon','authenticated','service_role')) = 3 $$);
select pg_temp.q('00-platform', 'structure', 'tabel auth.users ada dengan kolom id, email, raw_user_meta_data', $$ (select count(*) from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name in ('id','email','raw_user_meta_data')) = 3 $$);
select pg_temp.q('00-platform', 'structure', 'fungsi auth.uid() dan auth.jwt() ada', $$ to_regprocedure('auth.uid()') is not null and to_regprocedure('auth.jwt()') is not null $$);
select pg_temp.q('00-platform', 'behavior', 'auth.uid() membaca klaim sub dan auth.jwt() klaim lengkap', $$ (select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true)) is not null and auth.uid() = '11111111-1111-4111-8111-111111111111'::uuid and (select set_config('request.jwt.claims', '{"iat": 5}', true)) is not null and (auth.jwt() ->> 'iat') = '5' $$);

-- ===== 01-auth-session =====
-- =====================================================================
-- Verifikasi modul 01-auth-session (autentikasi, profil, sesi, pembatasan login). HANYA-BACA + uji perilaku yang selalu dibatalkan.
-- Prasyarat: migrasi modul ini sudah diterapkan. Dapat dijalankan sendiri. Keluaran: baris (module, kind, name, status, detail);
-- status PASS / FAIL / NOT VERIFIED. 'structure' = keberadaan dan konfigurasi objek; 'behavior' = aturan bisnis dijalankan nyata.
-- Uji perilaku memakai pengguna sementara pada sub-transaksi yang dibatalkan; tidak ada data uji yang tersimpan.
-- =====================================================================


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

-- ===== 02-organization =====
-- =====================================================================
-- Verifikasi modul 02-organization (struktur organisasi, jabatan, penugasan, pengaturan aplikasi, cakupan akses).
-- Prasyarat: modul 00-platform dan 01-auth-session. Uji perilaku selalu dibatalkan.
-- =====================================================================


select pg_temp.q('02-organization', 'structure', 'tabel org_nodes, positions, user_assignments, app_settings ada', $$ to_regclass('public.org_nodes') is not null and to_regclass('public.positions') is not null and to_regclass('public.user_assignments') is not null and to_regclass('public.app_settings') is not null $$);
select pg_temp.q('02-organization', 'structure', 'enum org_kind = grup, unit, departemen, divisi', $$ (select array_agg(enumlabel::text order by enumsortorder) from pg_enum where enumtypid = 'public.org_kind'::regtype) = array['grup','unit','departemen','divisi'] $$);
select pg_temp.q('02-organization', 'structure', 'RLS aktif pada keempat tabel', $$ (select bool_and(relrowsecurity) from pg_class where oid in ('public.org_nodes'::regclass, 'public.positions'::regclass, 'public.user_assignments'::regclass, 'public.app_settings'::regclass)) $$);
select pg_temp.q('02-organization', 'structure', 'trigger: guard hierarki, cascade nonaktif, guard penugasan, app_settings_touch', $$ (select count(*) from pg_trigger where not tgisinternal and tgname in ('org_nodes_guard','org_nodes_cascade_inactive','user_assignments_guard','app_settings_touch')) = 4 $$);
select pg_temp.q('02-organization', 'structure', 'fungsi cakupan: my_role, is_active_user, my_org_scope', $$ to_regprocedure('public.my_role()') is not null and to_regprocedure('public.is_active_user()') is not null and to_regprocedure('public.my_org_scope()') is not null $$);
select pg_temp.q('02-organization', 'structure', 'tepat satu node grup akar tanpa induk', $$ (select count(*) from public.org_nodes where kind = 'grup' and parent_id is null) = 1 and (select count(*) from public.org_nodes where kind = 'grup') = 1 $$);
select pg_temp.q('02-organization', 'structure', 'unit LAZ, WKF, TKQ, RTQ, MSJ ada di bawah grup (data awal)', $$ (select count(*) from public.org_nodes u join public.org_nodes g on g.id = u.parent_id and g.kind = 'grup' where u.kind = 'unit' and u.code in ('LAZ','WKF','TKQ','RTQ','MSJ')) = 5 $$);
select pg_temp.q('02-organization', 'structure', 'departemen PRG dan KEU ada di bawah LAZ (data awal)', $$ (select count(*) from public.org_nodes d join public.org_nodes u on u.id = d.parent_id and u.code = 'LAZ' where d.kind = 'departemen' and d.code in ('PRG','KEU')) = 2 $$);
select pg_temp.q('02-organization', 'structure', 'jabatan Manager dan Staff ada', $$ (select count(*) from public.positions where name in ('Manager','Staff')) = 2 $$);
select pg_temp.q('02-organization', 'structure', 'kunci app_settings (5 asumsi/pengaturan) ada', $$ (select count(*) from public.app_settings where key in ('meeting_number_format','attendance_statuses','verification_mode','notification_channels','minute_review_sla_days')) = 5 $$);
select pg_temp.q('02-organization', 'structure', 'anon tanpa akses; authenticated tidak dapat menghapus org_nodes atau mengubah/menyisipkan app_settings', $$ not has_table_privilege('anon', 'public.org_nodes', 'select') and not has_table_privilege('authenticated', 'public.org_nodes', 'delete') and not has_table_privilege('authenticated', 'public.app_settings', 'insert') and not has_table_privilege('authenticated', 'public.app_settings', 'delete') $$);

create or replace function pg_temp.suite_org() returns jsonb language plpgsql as $suite$
declare
  r jsonb := '[]'; v_laz uuid; v_prg uuid; v_keu uuid; v_unit uuid; v_dept uuid; v_pos uuid; v_n bigint; v_state text; v_msg text;
begin
  v_laz := (select id from public.org_nodes where code = 'LAZ');
  v_prg := (select id from public.org_nodes where code = 'PRG');
  v_keu := (select id from public.org_nodes where code = 'KEU');
  perform pg_temp.bt_user('admin', 'super_admin');
  perform pg_temp.bt_user('mgr', 'manager', 'PRG', 'Manager');
  perform pg_temp.bt_user('dir', 'direktur_unit', 'LAZ', 'Direktur');
  perform pg_temp.bt_user('staff', 'staff', 'PRG', 'Staff');

  -- hak tulis: hanya Super Admin, dan sejak M71 setiap perubahan struktur wajib persetujuan pihak berwenang (alur persetujuannya diuji di tests/db/admin-approvals.test.ts)
  v_state := pg_temp.bt_try('admin', format('insert into public.org_nodes (parent_id, kind, name, code, sort_order) values (%L, ''unit'', ''Unit Uji'', ''UJI'', 99)', (select id from public.org_nodes where kind = 'grup')));
  r := pg_temp.bt_r(r, 'Super Admin tanpa persetujuan tidak dapat menambah unit (YP403)', v_state = 'YP403', v_state);
  insert into public.admin_approvals (action, target_user, requested_by, reason, status, decided_at, expires_at, args, scope_nodes, ceo_only, summary)
    select 'tambah_node', d.target_user, pg_temp.bt_id('admin'), 'verifikasi modul', 'disetujui', now(), now() + interval '30 minutes', d.args, d.scope_nodes, d.ceo_only, d.summary
      from public.approval_descriptor('tambah_node', jsonb_build_object('parent', (select id from public.org_nodes where kind = 'grup'), 'name', 'Unit Uji', 'code', 'UJI')) d;
  v_state := pg_temp.bt_try('admin', format('insert into public.org_nodes (parent_id, kind, name, code, sort_order) values (%L, ''unit'', ''Unit Uji'', ''UJI'', 99)', (select id from public.org_nodes where kind = 'grup')));
  r := pg_temp.bt_r(r, 'Super Admin dengan persetujuan dapat menambah unit', v_state = '', v_state);
  v_state := pg_temp.bt_try('staff', format('insert into public.org_nodes (parent_id, kind, name, code, sort_order) values (%L, ''unit'', ''Unit Staf'', ''STF'', 98)', (select id from public.org_nodes where kind = 'grup')));
  r := pg_temp.bt_r(r, 'staf tidak dapat menambah unit (42501)', v_state = '42501', v_state);

  -- aturan hierarki (dijalankan sebagai pemilik: ini aturan data, bukan hak)
  begin
    insert into public.org_nodes (parent_id, kind, name, code, sort_order) values ((select id from public.org_nodes where kind = 'grup'), 'departemen', 'Salah Tempat', 'SLH', 1);
    v_msg := '';
  exception when others then v_msg := sqlerrm;
  end;
  r := pg_temp.bt_r(r, 'departemen tidak boleh langsung di bawah grup', v_msg like '%tidak boleh berada di bawah%', v_msg);

  begin
    update public.org_nodes set kind = 'unit' where id = v_prg;
    v_msg := '';
  exception when others then v_msg := sqlerrm;
  end;
  r := pg_temp.bt_r(r, 'jenis dan induk node tidak dapat diubah', v_msg like '%tidak dapat diubah%', v_msg);

  begin
    update public.org_nodes set is_active = false where kind = 'grup';
    v_msg := '';
  exception when others then v_msg := sqlerrm;
  end;
  r := pg_temp.bt_r(r, 'grup tidak dapat dinonaktifkan', v_msg like '%Grup tidak dapat dinonaktifkan%', v_msg);

  -- nonaktif berjenjang dan penugasan ke node nonaktif ditolak
  insert into public.org_nodes (parent_id, kind, name, code, sort_order) values ((select id from public.org_nodes where kind = 'grup'), 'unit', 'Unit Cascade', 'CSC', 97) returning id into v_unit;
  insert into public.org_nodes (parent_id, kind, name, code, sort_order) values (v_unit, 'departemen', 'Dept Cascade', 'DCS', 1) returning id into v_dept;
  update public.org_nodes set is_active = false where id = v_unit;
  r := pg_temp.bt_r(r, 'menonaktifkan unit ikut menonaktifkan departemennya', (select not is_active from public.org_nodes where id = v_dept), '');
  v_pos := (select id from public.positions where name = 'Staff');
  begin
    insert into public.user_assignments (user_id, org_node_id, position_id) values (pg_temp.bt_id('staff'), v_dept, v_pos);
    v_msg := '';
  exception when others then v_msg := sqlerrm;
  end;
  r := pg_temp.bt_r(r, 'penugasan ke node nonaktif ditolak', v_msg like '%nonaktif%', v_msg);

  -- cakupan akses (my_org_scope)
  v_n := pg_temp.bt_scalar('mgr', format('select count(*) from public.my_org_scope() s(id) where s.id = %L', v_prg));
  r := pg_temp.bt_r(r, 'manager PRG: cakupan memuat PRG', v_n = 1, v_n::text);
  v_n := pg_temp.bt_scalar('mgr', format('select count(*) from public.my_org_scope() s(id) where s.id = %L', v_keu));
  r := pg_temp.bt_r(r, 'manager PRG: cakupan TIDAK memuat KEU', v_n = 0, v_n::text);
  v_n := pg_temp.bt_scalar('dir', format('select count(*) from public.my_org_scope() s(id) where s.id in (%L, %L)', v_prg, v_keu));
  r := pg_temp.bt_r(r, 'direktur LAZ: cakupan memuat departemen turunan PRG dan KEU', v_n = 2, v_n::text);

  -- pengaturan aplikasi: dibaca semua pengguna masuk, diubah hanya Super Admin
  v_n := pg_temp.bt_scalar('staff', 'select count(*) from public.app_settings');
  r := pg_temp.bt_r(r, 'pengguna masuk dapat membaca pengaturan', v_n >= 5, v_n::text);
  v_n := pg_temp.bt_scalar('staff', 'with u as (update public.app_settings set description = description where key = ''minute_review_sla_days'' returning 1) select count(*) from u');
  r := pg_temp.bt_r(r, 'staf tidak dapat mengubah pengaturan (0 baris)', v_n = 0, v_n::text);
  v_n := pg_temp.bt_scalar('admin', 'with u as (update public.app_settings set description = description where key = ''minute_review_sla_days'' returning 1) select count(*) from u');
  r := pg_temp.bt_r(r, 'Super Admin tidak menulis pengaturan langsung (0 baris; hanya lewat fungsi yang digerbang, M71)', v_n = 0, v_n::text);

  return r;
end
$suite$;

select pg_temp.bt_run('02-organization', 'pg_temp.suite_org');

-- ===== 03-user-management =====
-- =====================================================================
-- Verifikasi modul 03-user-management (fungsi administrasi pengguna, peran, status, penugasan, penghapusan, undangan).
-- Prasyarat: modul 00, 01, 02, dan 04 (fungsi admin_* aktif didefinisikan ulang oleh migrasi 04-audit-security; lihat README).
-- Uji perilaku selalu dibatalkan.
-- =====================================================================


select pg_temp.q('03-user-management', 'structure', 'semua fungsi admin_* dan pembantu ada', $$ (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('admin_list_users','admin_update_user','admin_set_user_role','admin_set_user_active','admin_set_user_assignments','admin_delete_user','admin_log_invite','assignments_text','my_password_set')) = 9 $$);
select pg_temp.q('03-user-management', 'structure', 'trigger perlindungan Super Admin terakhir ada', $$ exists (select 1 from pg_trigger where tgrelid = 'public.profiles'::regclass and tgname = 'profiles_keep_super_admin') $$);
select pg_temp.q('03-user-management', 'structure', 'fungsi admin_*: authenticated boleh, anon tidak', $$ has_function_privilege('authenticated', 'public.admin_set_user_role(uuid,public.app_role)', 'execute') and not has_function_privilege('anon', 'public.admin_set_user_role(uuid,public.app_role)', 'execute') and not has_function_privilege('anon', 'public.admin_list_users()', 'execute') and not has_function_privilege('anon', 'public.admin_delete_user(uuid)', 'execute') $$);
select pg_temp.q('03-user-management', 'structure', 'semua fungsi admin_* SECURITY DEFINER dengan search_path kosong', $$ not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'admin\_%' escape '\' and (not p.prosecdef or not coalesce(p.proconfig @> array['search_path=""'], false))) $$);

-- Semua perubahan hak akses oleh Super Admin wajib persetujuan (M62). Pemeriksaan di bawah menguji fungsinya, jadi persetujuan dipasang lebih dulu
-- (seolah-olah sudah disetujui penyetuju berwenang); alur persetujuannya sendiri diuji di tests/db/admin-approvals.test.ts.
create or replace function pg_temp.bt_approve(p_requester text, p_action text, p_args jsonb) returns void language sql as $f$
  insert into public.admin_approvals (action, target_user, requested_by, reason, status, decided_at, expires_at, args, scope_nodes, ceo_only, summary)
  select p_action, d.target_user, pg_temp.bt_id(p_requester), 'verifikasi modul', 'disetujui', now(), now() + interval '30 minutes', d.args, d.scope_nodes, d.ceo_only, d.summary
    from public.approval_descriptor(p_action, p_args) d;
$f$;

create or replace function pg_temp.suite_users() returns jsonb language plpgsql as $suite$
declare
  r jsonb := '[]'; v_n bigint; v_state text; v_role text; v_active boolean; v_others int; v_target uuid; v_items jsonb; v_audit_before bigint; v_audit_after bigint;
begin
  perform pg_temp.bt_user('admin', 'super_admin');
  perform pg_temp.bt_user('mgr', 'manager', 'PRG', 'Manager');
  v_target := pg_temp.bt_user('target', 'staff');

  -- otorisasi: hanya Super Admin
  v_state := pg_temp.bt_try('mgr', 'select * from public.admin_list_users()');
  r := pg_temp.bt_r(r, 'non-admin tidak dapat melihat daftar pengguna (42501)', v_state = '42501', v_state);
  v_state := pg_temp.bt_try('mgr', format('select public.admin_set_user_role(%L, ''super_admin'')', v_target));
  r := pg_temp.bt_r(r, 'non-admin tidak dapat mengubah peran (42501)', v_state = '42501', v_state);
  v_state := pg_temp.bt_try('mgr', format('select public.admin_delete_user(%L)', v_target));
  r := pg_temp.bt_r(r, 'non-admin tidak dapat menghapus pengguna (42501)', v_state = '42501', v_state);
  set local role anon;
  begin perform public.admin_list_users(); v_state := ''; exception when others then v_state := sqlstate; end;
  reset role;
  r := pg_temp.bt_r(r, 'anon tidak dapat memanggil admin_list_users (42501)', v_state = '42501', v_state);

  -- Super Admin: daftar, ubah peran (mengakhiri sesi dan mencatat audit)
  v_n := pg_temp.bt_scalar('admin', 'select count(*) from public.admin_list_users()');
  r := pg_temp.bt_r(r, 'Super Admin melihat daftar pengguna', v_n >= 3, v_n::text);
  select count(*) into v_audit_before from public.audit_logs;
  perform pg_temp.bt_approve('admin', 'ubah_role_akun', jsonb_build_object('user', v_target, 'role', 'notulis'));
  v_state := pg_temp.bt_try('admin', format('select public.admin_set_user_role(%L, ''notulis'')', v_target));
  select role::text into v_role from public.profiles where id = v_target;
  r := pg_temp.bt_r(r, 'Super Admin mengubah peran', v_state = '' and v_role = 'notulis', v_state || '/' || coalesce(v_role, ''));
  select count(*) into v_audit_after from public.audit_logs;
  r := pg_temp.bt_r(r, 'perubahan peran menulis audit perubahan dan pemakaian persetujuan (transaksi yang sama)', v_audit_after = v_audit_before + 2, v_audit_before || '->' || v_audit_after);
  r := pg_temp.bt_r(r, 'perubahan peran mencabut sesi lama pengguna', (select session_revoked_at is not null from public.profiles where id = v_target), '');

  -- nonaktif dan aktif kembali
  perform pg_temp.bt_approve('admin', 'nonaktifkan_akun', jsonb_build_object('user', v_target));
  v_state := pg_temp.bt_try('admin', format('select public.admin_set_user_active(%L, false)', v_target));
  select is_active into v_active from public.profiles where id = v_target;
  r := pg_temp.bt_r(r, 'Super Admin menonaktifkan pengguna', v_state = '' and v_active = false, v_state);
  perform pg_temp.bt_approve('admin', 'aktifkan_akun', jsonb_build_object('user', v_target));
  perform pg_temp.bt_try('admin', format('select public.admin_set_user_active(%L, true)', v_target));

  -- penugasan: format valid diterima; ganda ditolak
  v_items := jsonb_build_array(jsonb_build_object('org_node_id', (select id from public.org_nodes where code = 'PRG'), 'position_id', (select id from public.positions where name = 'Staff')));
  perform pg_temp.bt_approve('admin', 'ubah_penugasan', jsonb_build_object('user', v_target, 'items', v_items));
  v_state := pg_temp.bt_try('admin', format('select public.admin_set_user_assignments(%L, %L::jsonb)', v_target, v_items::text));
  v_n := (select count(*) from public.user_assignments where user_id = v_target);
  r := pg_temp.bt_r(r, 'penugasan ditetapkan', v_state = '' and v_n = 1, v_state || '/' || v_n);
  v_state := pg_temp.bt_try('admin', format('select public.admin_set_user_assignments(%L, %L::jsonb)', v_target, (v_items || v_items)::text));
  r := pg_temp.bt_r(r, 'penugasan ganda ditolak', v_state <> '', v_state);

  -- Super Admin terakhir tidak dapat diturunkan (hanya dapat diuji bila tidak ada Super Admin lain di database ini)
  select count(*) into v_others from public.profiles where role = 'super_admin' and is_active and id <> pg_temp.bt_id('admin');
  if v_others = 0 then
    v_state := pg_temp.bt_try('admin', format('select public.admin_set_user_role(%L, ''staff'')', pg_temp.bt_id('admin')));
    r := pg_temp.bt_r(r, 'Super Admin aktif terakhir tidak dapat diturunkan', v_state <> '', v_state);
  else
    r := r || jsonb_build_array(jsonb_build_object('name', 'Super Admin aktif terakhir tidak dapat diturunkan (dilewati: ada Super Admin lain di database ini)', 'ok', true, 'detail', 'SKIPPED'));
  end if;

  -- hapus akun: tidak dapat menghapus diri sendiri; menghapus akun lain menulis audit
  v_state := pg_temp.bt_try('admin', format('select public.admin_delete_user(%L)', pg_temp.bt_id('admin')));
  r := pg_temp.bt_r(r, 'Super Admin tidak dapat menghapus akunnya sendiri', v_state <> '', v_state);
  select count(*) into v_audit_before from public.audit_logs;
  perform pg_temp.bt_approve('admin', 'hapus_akun', jsonb_build_object('user', pg_temp.bt_id('mgr')));
  v_state := pg_temp.bt_try('admin', format('select public.admin_delete_user(%L)', pg_temp.bt_id('mgr')));
  select count(*) into v_audit_after from public.audit_logs;
  r := pg_temp.bt_r(r, 'hapus akun lain berhasil dan menulis audit (penghapusan dan pemakaian persetujuan)', v_state = '' and v_audit_after = v_audit_before + 2, v_state || '/' || v_audit_before || '->' || v_audit_after);

  return r;
end
$suite$;

select pg_temp.bt_run('03-user-management', 'pg_temp.suite_users');

-- ===== 04-audit-security =====
-- =====================================================================
-- Verifikasi modul 04-audit-security (audit_logs hanya-tambah, write_audit, audit organisasi, jejak ekspor).
-- Prasyarat: modul 00, 01, 02. Uji perilaku selalu dibatalkan. Catatan: pemantauan keamanan independen BELUM ada di basis data
-- (lihat README); hanya audit bisnis yang diverifikasi di sini.
-- =====================================================================


select pg_temp.q('04-audit-security', 'structure', 'tabel audit_logs ada dengan kolom wajib', $$ (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'audit_logs' and column_name in ('id','at','actor_id','actor_name','action','object_type','object_label','summary','changes')) = 9 $$);
select pg_temp.q('04-audit-security', 'structure', 'RLS aktif dan hanya kebijakan select untuk Super Admin', $$ (select relrowsecurity from pg_class where oid = 'public.audit_logs'::regclass) and (select count(*) from pg_policies where schemaname = 'public' and tablename = 'audit_logs') = 1 and exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'audit_logs' and cmd = 'SELECT') $$);
select pg_temp.q('04-audit-security', 'structure', 'trigger tahan-ubah: UPDATE/DELETE dan TRUNCATE ditolak', $$ (select count(*) from pg_trigger where tgrelid = 'public.audit_logs'::regclass and tgname in ('audit_logs_no_change','audit_logs_no_truncate')) = 2 $$);
select pg_temp.q('04-audit-security', 'structure', 'klien hanya boleh SELECT pada audit_logs; anon tidak ada akses', $$ has_table_privilege('authenticated', 'public.audit_logs', 'select') and not has_table_privilege('authenticated', 'public.audit_logs', 'insert') and not has_table_privilege('authenticated', 'public.audit_logs', 'update') and not has_table_privilege('authenticated', 'public.audit_logs', 'delete') and not has_table_privilege('anon', 'public.audit_logs', 'select') $$);
select pg_temp.q('04-audit-security', 'structure', 'write_audit tidak dapat dipanggil klien (hanya fungsi berhak)', $$ not has_function_privilege('authenticated', 'public.write_audit(text,text,text,text,jsonb)', 'execute') and not has_function_privilege('anon', 'public.write_audit(text,text,text,text,jsonb)', 'execute') $$);
select pg_temp.q('04-audit-security', 'structure', 'trigger audit organisasi dan jabatan, serta admin_log_audit_export, ada', $$ exists (select 1 from pg_trigger where tgname = 'org_nodes_audit') and exists (select 1 from pg_trigger where tgname = 'positions_audit') and to_regprocedure('public.admin_log_audit_export(integer,text)') is not null $$);
select pg_temp.q('04-audit-security', 'structure', 'fungsi trigger audit tidak dapat dipanggil klien', $$ not has_function_privilege('authenticated', 'public.org_nodes_audit()', 'execute') and not has_function_privilege('authenticated', 'public.positions_audit()', 'execute') $$);

create or replace function pg_temp.suite_audit() returns jsonb language plpgsql as $suite$
declare
  r jsonb := '[]'; v_n bigint; v_a bigint; v_b bigint; v_state text; v_msg text; v_id bigint; v_unit uuid;
begin
  perform pg_temp.bt_user('admin', 'super_admin');
  perform pg_temp.bt_user('staff', 'staff');

  -- tahan-ubah: bahkan pemilik tidak dapat mengubah, menghapus, atau mengosongkan
  select id into v_id from public.audit_logs order by id limit 1;
  if v_id is null then
    perform public.write_audit('Uji', 'Uji', 'Uji', 'Baris uji');
    select id into v_id from public.audit_logs order by id limit 1;
  end if;
  begin update public.audit_logs set summary = 'diubah' where id = v_id; v_msg := ''; exception when others then v_msg := sqlerrm; end;
  r := pg_temp.bt_r(r, 'UPDATE audit_logs ditolak', v_msg like '%tidak dapat diubah atau dihapus%', v_msg);
  begin delete from public.audit_logs where id = v_id; v_msg := ''; exception when others then v_msg := sqlerrm; end;
  r := pg_temp.bt_r(r, 'DELETE audit_logs ditolak', v_msg like '%tidak dapat diubah atau dihapus%', v_msg);
  begin truncate public.audit_logs; v_msg := ''; exception when others then v_msg := sqlerrm; end;
  r := pg_temp.bt_r(r, 'TRUNCATE audit_logs ditolak', v_msg like '%tidak dapat diubah atau dihapus%', v_msg);

  -- klien tidak dapat menulis atau memalsukan
  v_state := pg_temp.bt_try('admin', 'insert into public.audit_logs (actor_name, action, object_type, object_label, summary) values (''x'', ''x'', ''x'', ''x'', ''x'')');
  r := pg_temp.bt_r(r, 'Super Admin pun tidak dapat INSERT langsung ke audit_logs (42501)', v_state = '42501', v_state);
  v_state := pg_temp.bt_try('admin', 'select public.write_audit(''Palsu'', ''Palsu'', ''Palsu'', ''Palsu'')');
  r := pg_temp.bt_r(r, 'klien tidak dapat memanggil write_audit (42501)', v_state = '42501', v_state);

  -- pembacaan: hanya Super Admin
  v_a := pg_temp.bt_scalar('admin', 'select count(*) from public.audit_logs');
  v_b := pg_temp.bt_scalar('staff', 'select count(*) from public.audit_logs');
  r := pg_temp.bt_r(r, 'Super Admin membaca audit; staf melihat 0 baris', v_a >= 1 and v_b = 0, v_a || '/' || v_b);

  -- perubahan organisasi tercatat (pelaku dari sesi), dan jejak ekspor
  select count(*) into v_a from public.audit_logs;
  -- Menambah unit wajib persetujuan (M71): dipasang lebih dulu seolah-olah sudah disetujui; alur persetujuannya diuji di tests/db/admin-approvals.test.ts.
  insert into public.admin_approvals (action, target_user, requested_by, reason, status, decided_at, expires_at, args, scope_nodes, ceo_only, summary)
    select 'tambah_node', d.target_user, pg_temp.bt_id('admin'), 'verifikasi modul', 'disetujui', now(), now() + interval '30 minutes', d.args, d.scope_nodes, d.ceo_only, d.summary
      from public.approval_descriptor('tambah_node', jsonb_build_object('parent', (select id from public.org_nodes where kind = 'grup'), 'name', 'Unit Audit Uji', 'code', 'AUD')) d;
  perform pg_temp.bt_become('admin');
  insert into public.org_nodes (parent_id, kind, name, code, sort_order) values ((select id from public.org_nodes where kind = 'grup'), 'unit', 'Unit Audit Uji', 'AUD', 96) returning id into v_unit;
  reset role;
  select count(*) into v_b from public.audit_logs where object_type = 'Organisasi' and object_label = 'Unit Audit Uji' and actor_id = pg_temp.bt_id('admin');
  r := pg_temp.bt_r(r, 'penambahan unit tercatat dengan pelaku dari sesi', v_b = 1, v_b::text);

  select count(*) into v_a from public.audit_logs;
  v_state := pg_temp.bt_try('admin', 'select public.admin_log_audit_export(10, ''uji'')');
  select count(*) into v_b from public.audit_logs;
  r := pg_temp.bt_r(r, 'ekspor audit dicatat (audit atas audit)', v_state = '' and v_b = v_a + 1, v_state);
  v_state := pg_temp.bt_try('staff', 'select public.admin_log_audit_export(10, ''uji'')');
  r := pg_temp.bt_r(r, 'non-admin tidak dapat mencatat ekspor (42501)', v_state = '42501', v_state);

  return r;
end
$suite$;

select pg_temp.bt_run('04-audit-security', 'pg_temp.suite_audit');
select pg_temp.nv('04-audit-security', 'structure', 'pemantauan keamanan independen, peringatan, salinan log di luar basis data', 'BELUM DIIMPLEMENTASIKAN di basis data (lihat docs/production/SECURITY_NOTIFICATION_ARCHITECTURE.md dan README modul).');

-- ===== 05-meetings =====
-- =====================================================================
-- Verifikasi modul 05-meetings (rapat, peserta, kehadiran, agenda, izin akses, jalur tulis, direktori orang).
-- Prasyarat: modul 00, 01, 02, 04 dan migrasi modul ini (8, 9, 10). Uji perilaku selalu dibatalkan; tidak ada data uji tersimpan.
-- =====================================================================


select pg_temp.q('05-meetings', 'structure', 'tabel rapat ada: meeting_types, meetings, meeting_participants, meeting_agendas, meeting_access', $$ (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relname in ('meeting_types','meetings','meeting_participants','meeting_agendas','meeting_access') and relkind = 'r') = 5 $$);
select pg_temp.q('05-meetings', 'structure', 'RLS aktif pada kelima tabel', $$ (select bool_and(relrowsecurity) from pg_class where oid in ('public.meeting_types'::regclass, 'public.meetings'::regclass, 'public.meeting_participants'::regclass, 'public.meeting_agendas'::regclass, 'public.meeting_access'::regclass)) $$);
select pg_temp.q('05-meetings', 'structure', 'kolom migrasi 9 pada meetings: moderator_id, row_version, created_request_id', $$ (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'meetings' and column_name in ('moderator_id','row_version','created_request_id')) = 3 $$);
select pg_temp.q('05-meetings', 'structure', 'enum klasifikasi, status, dan mode rapat', $$ (select array_agg(enumlabel::text order by enumsortorder) from pg_enum where enumtypid = 'public.meeting_classification'::regtype) = array['umum','internal','rahasia'] and (select array_agg(enumlabel::text order by enumsortorder) from pg_enum where enumtypid = 'public.meeting_status'::regtype) = array['dijadwalkan','berlangsung','selesai','dibatalkan'] and (select array_agg(enumlabel::text order by enumsortorder) from pg_enum where enumtypid = 'public.meeting_mode'::regtype) = array['luring','daring','hibrida'] $$);
select pg_temp.q('05-meetings', 'structure', 'constraint: urutan waktu, konsistensi pembatalan, unik (rapat, peserta) dan (rapat, posisi agenda)', $$ exists (select 1 from pg_constraint where conname = 'meetings_time_order') and exists (select 1 from pg_constraint where conname = 'meetings_cancel_consistent') and exists (select 1 from pg_constraint where conname = 'meeting_agendas_position_unique') and exists (select 1 from pg_constraint where conrelid = 'public.meeting_participants'::regclass and contype = 'u') $$);
select pg_temp.q('05-meetings', 'structure', 'indeks unik nomor rapat dan indeks request_id idempoten', $$ exists (select 1 from pg_indexes where indexname = 'meetings_number_unique') and exists (select 1 from pg_indexes where indexname = 'meetings_request_unique') $$);
select pg_temp.q('05-meetings', 'structure', 'fungsi hak: can_view_meeting, can_create_meeting_at, can_manage_meeting, is_meeting_leader, org_node_unit, my_unit_ids', $$ (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('can_view_meeting','can_create_meeting_at','can_manage_meeting','is_meeting_leader','org_node_unit','my_unit_ids')) = 6 $$);
select pg_temp.q('05-meetings', 'structure', 'lima fungsi tulis dan dua fungsi direktori ada', $$ (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('meeting_create','meeting_update','meeting_cancel','meeting_set_roster','meeting_set_attendance','assignable_people','visible_people')) = 7 $$);
select pg_temp.q('05-meetings', 'structure', 'trigger: guard, versi, moderator, peserta, audit akses', $$ (select count(*) from pg_trigger where not tgisinternal and tgname in ('meetings_guard','meetings_bump_version','meetings_moderator_guard','meeting_participants_guard','meeting_access_audit')) = 5 $$);
select pg_temp.q('05-meetings', 'structure', 'kebijakan RLS: hanya SELECT pada rapat/peserta/agenda/akses dan pada meeting_types (ubah lewat fungsi yang digerbang, M71)', $$ (select count(*) from pg_policies where schemaname = 'public' and tablename in ('meetings','meeting_participants','meeting_agendas','meeting_access') and cmd = 'SELECT') = 5 and not exists (select 1 from pg_policies where schemaname = 'public' and tablename in ('meetings','meeting_participants','meeting_agendas','meeting_access') and cmd <> 'SELECT') and (select count(*) from pg_policies where schemaname = 'public' and tablename = 'meeting_types') = 1 $$);
select pg_temp.q('05-meetings', 'structure', 'klien tidak punya hak tulis langsung pada tabel rapat; anon tidak punya akses', $$ not has_table_privilege('authenticated', 'public.meetings', 'insert') and not has_table_privilege('authenticated', 'public.meetings', 'update') and not has_table_privilege('authenticated', 'public.meetings', 'delete') and not has_table_privilege('authenticated', 'public.meeting_participants', 'insert') and not has_table_privilege('anon', 'public.meetings', 'select') $$);
select pg_temp.q('05-meetings', 'structure', 'fungsi tulis dan direktori: authenticated boleh, anon tidak; helper internal tidak dapat dipanggil klien', $$ has_function_privilege('authenticated', 'public.meeting_create(uuid,text,text,text,uuid,public.meeting_classification,public.meeting_mode,text,text,timestamptz,timestamptz,uuid,uuid,uuid,uuid[],jsonb)', 'execute') and not has_function_privilege('anon', 'public.meeting_cancel(uuid,integer,text)', 'execute') and not has_function_privilege('anon', 'public.assignable_people()', 'execute') and not has_function_privilege('authenticated', 'public.meeting_assert_active(uuid,text)', 'execute') and not has_function_privilege('authenticated', 'public.person_position_label(uuid)', 'execute') $$);
select pg_temp.q('05-meetings', 'structure', 'semua fungsi SECURITY DEFINER bermodul ini memakai search_path kosong', $$ not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef and (p.proname like 'meeting\_%' escape '\' or p.proname in ('can_view_meeting','can_create_meeting_at','can_manage_meeting','is_meeting_leader','org_node_unit','my_unit_ids','meetings_guard','meetings_moderator_guard','assignable_people','visible_people','person_position_label')) and not coalesce(p.proconfig @> array['search_path=""'], false)) $$);
select pg_temp.q('05-meetings', 'structure', 'audit izin akses rapat memakai label netral (meeting_label) dan tidak dapat dipanggil klien (migrasi 11)', $$ (select p.prosrc like '%public.meeting_label(%' and p.prosecdef and coalesce(p.proconfig @> array['search_path=""'], false) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'meeting_access_audit') and not has_function_privilege('authenticated', 'public.meeting_access_audit()', 'execute') and not has_function_privilege('anon', 'public.meeting_access_audit()', 'execute') $$);
select pg_temp.q('05-meetings', 'structure', 'migrasi 12: meeting_save dan meeting_save_roster ada, search_path kosong, hanya authenticated', $$ (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('meeting_save','meeting_save_roster') and p.prosecdef and coalesce(p.proconfig @> array['search_path=""'], false)) = 2 and has_function_privilege('authenticated', 'public.meeting_save_roster(uuid,integer,jsonb)', 'execute') and not has_function_privilege('anon', 'public.meeting_save_roster(uuid,integer,jsonb)', 'execute') $$);
select pg_temp.q('05-meetings', 'structure', 'migrasi 12: meeting_update dan meeting_set_roster tidak dapat dipanggil klien', $$ not has_function_privilege('authenticated', 'public.meeting_set_roster(uuid,uuid[])', 'execute') and not has_function_privilege('authenticated', 'public.meeting_update(uuid,integer,text,text,text,text,uuid,public.meeting_classification,public.meeting_mode,text,text,timestamptz,timestamptz,uuid,uuid,uuid)', 'execute') $$);
select pg_temp.q('05-meetings', 'structure', 'migrasi 12: riwayat perubahan ber-RLS, hanya baca bagi klien', $$ (select relrowsecurity from pg_class where oid = 'public.meeting_change_history'::regclass) and not has_table_privilege('authenticated', 'public.meeting_change_history', 'insert') and not has_table_privilege('authenticated', 'public.meeting_change_history', 'update') and not has_table_privilege('authenticated', 'public.meeting_change_history', 'delete') and not has_table_privilege('anon', 'public.meeting_change_history', 'select') and (select count(*) from pg_policies where schemaname = 'public' and tablename = 'meeting_change_history' and cmd = 'SELECT') = 1 $$);
select pg_temp.q('05-meetings', 'structure', 'migrasi 12: perubahan kehadiran menaikkan versi rapat', $$ exists (select 1 from pg_trigger where not tgisinternal and tgname = 'meeting_participants_bump_version') and not has_function_privilege('authenticated', 'public.meeting_attendance_bump_version()', 'execute') $$);
select pg_temp.q('05-meetings', 'structure', 'migrasi 14: meeting_advance ada, search_path kosong, hanya authenticated', $$ (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'meeting_advance' and p.prosecdef and coalesce(p.proconfig @> array['search_path=""'], false)) = 1 and has_function_privilege('authenticated', 'public.meeting_advance(uuid,integer,public.meeting_status)', 'execute') and not has_function_privilege('anon', 'public.meeting_advance(uuid,integer,public.meeting_status)', 'execute') $$);
select pg_temp.q('05-meetings', 'structure', 'migrasi 15: meeting_set_notetaker ada, search_path kosong, hanya authenticated', $$ (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'meeting_set_notetaker' and p.prosecdef and coalesce(p.proconfig @> array['search_path=""'], false)) = 1 and has_function_privilege('authenticated', 'public.meeting_set_notetaker(uuid,integer,uuid)', 'execute') and not has_function_privilege('anon', 'public.meeting_set_notetaker(uuid,integer,uuid)', 'execute') $$);
select pg_temp.q('05-meetings', 'structure', 'migrasi 21: penanggung jawab ber-RLS, klien hanya baca; pembantu internal tidak dapat dipanggil', $$ (select relrowsecurity from pg_class where oid = 'public.meeting_managers'::regclass) and not has_table_privilege('authenticated', 'public.meeting_managers', 'insert') and not has_table_privilege('authenticated', 'public.meeting_managers', 'delete') and not has_table_privilege('anon', 'public.meeting_managers', 'select') and has_function_privilege('authenticated', 'public.meeting_transfer_manager(uuid,uuid,uuid)', 'execute') and not has_function_privilege('anon', 'public.meeting_add_manager(uuid,uuid)', 'execute') and not has_function_privilege('authenticated', 'public.is_eligible_manager(uuid,uuid)', 'execute') $$);
select pg_temp.q('05-meetings', 'structure', 'migrasi 22: lima pemicu invarian penanggung jawab, ditunda sampai commit', $$ (select count(*) from pg_trigger where tgname in ('meeting_managers_keep_one','meetings_keep_manager','profiles_keep_meeting_manager','assignments_keep_meeting_manager','org_nodes_keep_meeting_manager') and tgdeferrable and tginitdeferred) = 5 $$);
select pg_temp.q('05-meetings', 'structure', 'data awal: lima jenis rapat', $$ (select count(*) from public.meeting_types where code in ('rutin','koordinasi','evaluasi','keputusan','khusus')) = 5 $$);

create or replace function pg_temp.suite_meetings() returns jsonb language plpgsql as $suite$
declare
  r jsonb := '[]'; v_node uuid; v_id uuid; v_id2 uuid; v_req uuid := gen_random_uuid(); v_ver int; v_n bigint; v_rows bigint; v_call text; v_other text; v_lbl text; v_sum text; v_chg text; v_act text; v_title text;
begin
  v_node := (select id from public.org_nodes where code = 'PRG');
  perform pg_temp.bt_user('mgr', 'manager', 'PRG', 'Manager');
  perform pg_temp.bt_user('mgrKeu', 'manager', 'KEU', 'Manager');
  perform pg_temp.bt_user('staff', 'staff', 'PRG', 'Staff');
  perform pg_temp.bt_user('notetaker', 'notulis', 'PRG', 'Staff');
  perform pg_temp.bt_user('outsider', 'staff', 'WKF', 'Staff');
  perform pg_temp.bt_user('rekan', 'staff', 'PRG', 'Staff');

  v_call := format($f$select public.meeting_create(%L, 'Rapat Uji Perilaku', 'tujuan', 'koordinasi', %L, 'internal', 'luring', 'Ruang A', null,
      '2026-12-10T09:00:00+07:00', '2026-12-10T11:00:00+07:00', %L, %L, null, %L::uuid[], '[{"topic":"Pembukaan"},{"topic":"Pembahasan"}]'::jsonb)$f$,
      v_req, v_node, pg_temp.bt_id('mgr'), pg_temp.bt_id('notetaker'), '{' || pg_temp.bt_id('staff') || '}');

  -- 1-3. membuat: berhasil, idempoten, peserta dan agenda
  perform pg_temp.bt_become('mgr'); execute v_call into v_id; reset role;
  r := pg_temp.bt_r(r, 'pengelola dalam cakupan membuat rapat', v_id is not null, coalesce(v_id::text, 'null'));
  perform pg_temp.bt_become('mgr'); execute v_call into v_id2; reset role;
  select count(*) into v_n from public.meetings where created_request_id = v_req;
  r := pg_temp.bt_r(r, 'idempoten: permintaan sama mengembalikan rapat yang sama (satu baris)', v_id2 = v_id and v_n = 1, v_n::text);
  select count(*) into v_n from public.meeting_participants where meeting_id = v_id;
  select count(*) into v_rows from public.meeting_agendas where meeting_id = v_id;
  r := pg_temp.bt_r(r, 'pimpinan, notulis, dan peserta menjadi 3 peserta; agenda 2', v_n = 3 and v_rows = 2, v_n || '/' || v_rows);

  -- 4. ditolak
  r := pg_temp.bt_r(r, 'staf tidak boleh membuat (42501)', pg_temp.bt_try('staff', v_call) = '42501', '');
  r := pg_temp.bt_r(r, 'notulis tidak boleh membuat (42501)', pg_temp.bt_try('notetaker', v_call) = '42501', '');
  v_other := replace(v_call, quote_literal(v_req), quote_literal(gen_random_uuid()));
  r := pg_temp.bt_r(r, 'pengelola KEU tidak boleh membuat di PRG (42501)', pg_temp.bt_try('mgrKeu', v_other) = '42501', '');

  -- 5. RLS baca
  v_n := pg_temp.bt_scalar('mgr', format('select count(*) from public.meetings where id = %L', v_id));
  r := pg_temp.bt_r(r, 'pembuat melihat rapat lewat RLS', v_n = 1, v_n::text);
  v_n := pg_temp.bt_scalar('outsider', format('select count(*) from public.meetings where id = %L', v_id));
  r := pg_temp.bt_r(r, 'pihak luar tidak melihat rapat internal', v_n = 0, v_n::text);

  -- 6. tulis langsung ditolak
  r := pg_temp.bt_r(r, 'INSERT langsung ke meetings ditolak (42501)', pg_temp.bt_try('mgr', format('insert into public.meetings (title, meeting_type_id, org_node_id, starts_at, ends_at, leader_id, created_by) select ''abc'', id, %L, now(), now() + interval ''1 hour'', %L, %L from public.meeting_types limit 1', v_node, pg_temp.bt_id('mgr'), pg_temp.bt_id('mgr'))) = '42501', '');

  -- 7. ubah
  select row_version into v_ver from public.meetings where id = v_id;
  r := pg_temp.bt_r(r, 'ubah dengan versi benar berhasil', pg_temp.bt_try('mgr', format($u$select public.meeting_save(%L, %s, null, 'Judul Diubah Uji', 'tujuan', 'koordinasi', %L, 'internal', 'luring', 'Ruang A', null, '2026-12-10T09:00:00+07:00', '2026-12-10T11:00:00+07:00', %L, %L, null, %L::uuid[], '[{"topic":"Pembukaan"},{"topic":"Pembahasan"}]'::jsonb)$u$, v_id, v_ver, v_node, pg_temp.bt_id('mgr'), pg_temp.bt_id('notetaker'), '{' || pg_temp.bt_id('staff') || '}')) = '', '');
  r := pg_temp.bt_r(r, 'versi lama ditolak (YP001)', pg_temp.bt_try('mgr', format($u$select public.meeting_save(%L, %s, null, 'Judul Lama Uji', 'tujuan', 'koordinasi', %L, 'internal', 'luring', 'Ruang A', null, '2026-12-10T09:00:00+07:00', '2026-12-10T11:00:00+07:00', %L, %L, null, %L::uuid[], '[{"topic":"Pembukaan"},{"topic":"Pembahasan"}]'::jsonb)$u$, v_id, v_ver, v_node, pg_temp.bt_id('mgr'), pg_temp.bt_id('notetaker'), '{' || pg_temp.bt_id('staff') || '}')) = 'YP001', '');
  select row_version into v_ver from public.meetings where id = v_id;
  r := pg_temp.bt_r(r, 'ubah jadwal tanpa alasan ditolak (22023)', pg_temp.bt_try('mgr', format($u$select public.meeting_save(%L, %s, null, 'Judul Diubah Uji', 'tujuan', 'koordinasi', %L, 'internal', 'luring', 'Ruang A', null, '2026-12-11T09:00:00+07:00', '2026-12-11T11:00:00+07:00', %L, %L, null, %L::uuid[], '[{"topic":"Pembukaan"},{"topic":"Pembahasan"}]'::jsonb)$u$, v_id, v_ver, v_node, pg_temp.bt_id('mgr'), pg_temp.bt_id('notetaker'), '{' || pg_temp.bt_id('staff') || '}')) = '22023', '');
  r := pg_temp.bt_r(r, 'staf tidak boleh mengubah (42501)', pg_temp.bt_try('staff', format($u$select public.meeting_save(%L, %s, null, 'Judul Staf Uji', 'tujuan', 'koordinasi', %L, 'internal', 'luring', 'Ruang A', null, '2026-12-10T09:00:00+07:00', '2026-12-10T11:00:00+07:00', %L, %L, null, %L::uuid[], '[{"topic":"Pembukaan"},{"topic":"Pembahasan"}]'::jsonb)$u$, v_id, v_ver, v_node, pg_temp.bt_id('mgr'), pg_temp.bt_id('notetaker'), '{' || pg_temp.bt_id('staff') || '}')) = '42501', '');
  r := pg_temp.bt_r(r, 'fungsi ubah lama tidak dapat dipanggil klien (42501)', pg_temp.bt_try('mgr', format('select public.meeting_set_roster(%L, %L::uuid[])', v_id, '{}')) = '42501', '');
  r := pg_temp.bt_r(r, 'ubah jadwal dengan alasan berhasil', pg_temp.bt_try('mgr', format($u$select public.meeting_save(%L, %s, 'PENANDA-ALASAN pindah', 'Judul Diubah Uji', 'tujuan', 'koordinasi', %L, 'internal', 'luring', 'Ruang A', null, '2026-12-11T09:00:00+07:00', '2026-12-11T11:00:00+07:00', %L, %L, null, %L::uuid[], '[{"topic":"Pembukaan"},{"topic":"Pembahasan"}]'::jsonb)$u$, v_id, v_ver, v_node, pg_temp.bt_id('mgr'), pg_temp.bt_id('notetaker'), '{' || pg_temp.bt_id('staff') || '}')) = '', '');
  select count(*) into v_n from public.meeting_change_history where meeting_id = v_id and reason = 'PENANDA-ALASAN pindah';
  r := pg_temp.bt_r(r, 'alasan tersimpan di riwayat perubahan', v_n = 1, v_n::text);
  select count(*) into v_n from public.audit_logs where (object_label || summary || coalesce(changes::text, '')) like '%PENANDA-ALASAN%';
  r := pg_temp.bt_r(r, 'alasan tidak masuk audit', v_n = 0, v_n::text);
  v_n := pg_temp.bt_scalar('outsider', format('select count(*) from public.meeting_change_history where meeting_id = %L', v_id));
  r := pg_temp.bt_r(r, 'pihak luar tidak membaca riwayat perubahan', v_n = 0, v_n::text);
  select row_version into v_ver from public.meetings where id = v_id;

  -- 8. peserta dan kehadiran
  r := pg_temp.bt_r(r, 'peserta dari luar unit penyelenggara ditolak (22023, migrasi M87)', pg_temp.bt_try('mgr', format('select public.meeting_save_roster(%L, %s, %L::jsonb)', v_id, v_ver, (select jsonb_agg(jsonb_build_object('user_id', pg_temp.bt_id(k), 'attendance_status', 'Belum konfirmasi')) from unnest(array['mgr','notetaker','staff','outsider']) as k))) = '22023', '');
  r := pg_temp.bt_r(r, 'atur peserta (menambah rekan satu unit)', pg_temp.bt_try('mgr', format('select public.meeting_save_roster(%L, %s, %L::jsonb)', v_id, v_ver, (select jsonb_agg(jsonb_build_object('user_id', pg_temp.bt_id(k), 'attendance_status', 'Belum konfirmasi')) from unnest(array['mgr','notetaker','staff','rekan']) as k))) = '', '');
  r := pg_temp.bt_r(r, 'daftar peserta berdasarkan versi lama ditolak (YP001)', pg_temp.bt_try('mgr', format('select public.meeting_save_roster(%L, %s, %L::jsonb)', v_id, v_ver, (select jsonb_agg(jsonb_build_object('user_id', pg_temp.bt_id(k), 'attendance_status', 'Hadir')) from unnest(array['mgr','notetaker']) as k))) = 'YP001', '');
  r := pg_temp.bt_r(r, 'peserta mengisi kehadirannya sendiri', pg_temp.bt_try('staff', format('select public.meeting_set_attendance(%L, %L, ''Hadir'')', v_id, pg_temp.bt_id('staff'))) = '', '');
  r := pg_temp.bt_r(r, 'peserta lain tidak boleh mengisi milik orang lain (42501)', pg_temp.bt_try('rekan', format('select public.meeting_set_attendance(%L, %L, ''Hadir'')', v_id, pg_temp.bt_id('staff'))) = '42501', '');
  r := pg_temp.bt_r(r, 'status kehadiran tidak dikenal ditolak', pg_temp.bt_try('staff', format('select public.meeting_set_attendance(%L, %L, ''Terbang'')', v_id, pg_temp.bt_id('staff'))) <> '', '');

  -- 9. direktori
  v_n := pg_temp.bt_scalar('mgr', 'select count(*) from public.assignable_people()');
  r := pg_temp.bt_r(r, 'pengelola memperoleh daftar orang', v_n >= 5, v_n::text);
  r := pg_temp.bt_r(r, 'staf ditolak daftar orang (42501)', pg_temp.bt_try('staff', 'select * from public.assignable_people()') = '42501', '');
  v_n := pg_temp.bt_scalar('rekan', format('select count(*) from public.visible_people(array[%L::uuid, %L::uuid])', pg_temp.bt_id('mgr'), pg_temp.bt_id('mgrKeu')));
  r := pg_temp.bt_r(r, 'visible_people hanya orang pada rapat yang terlihat', v_n = 1, v_n::text);

  -- 10. batalkan
  select row_version into v_ver from public.meetings where id = v_id;
  r := pg_temp.bt_r(r, 'alasan pembatalan terlalu pendek ditolak (22023)', pg_temp.bt_try('mgr', format('select public.meeting_cancel(%L, %s, ''abc'')', v_id, v_ver)) = '22023', '');
  r := pg_temp.bt_r(r, 'batalkan rapat', pg_temp.bt_try('mgr', format('select public.meeting_cancel(%L, %s, ''Narasumber berhalangan'')', v_id, v_ver)) = '', '');
  r := pg_temp.bt_r(r, 'batal dua kali ditolak (55000)', pg_temp.bt_try('mgr', format('select public.meeting_cancel(%L, %s, ''Dibatalkan lagi uji'')', v_id, v_ver + 1)) = '55000', '');
  select count(*) into v_n from public.meetings where id = v_id and status = 'dibatalkan' and cancelled_at is not null;
  r := pg_temp.bt_r(r, 'status dibatalkan konsisten dengan waktu dan alasan', v_n = 1, v_n::text);

  -- 10b. mulai dan selesaikan (migrasi 14), pada rapat uji kedua
  perform pg_temp.bt_become('mgr'); execute replace(v_call, quote_literal(v_req), quote_literal(gen_random_uuid())) into v_id2; reset role;
  select row_version into v_ver from public.meetings where id = v_id2;
  r := pg_temp.bt_r(r, 'peserta biasa tidak boleh memulai rapat (42501)', pg_temp.bt_try('staff', format('select public.meeting_advance(%L, %s, ''berlangsung'')', v_id2, v_ver)) = '42501', '');
  r := pg_temp.bt_r(r, 'rapat tidak dapat langsung diselesaikan (55000)', pg_temp.bt_try('mgr', format('select public.meeting_advance(%L, %s, ''selesai'')', v_id2, v_ver)) = '55000', '');
  r := pg_temp.bt_r(r, 'mulai dengan versi lama ditolak (YP001)', pg_temp.bt_try('mgr', format('select public.meeting_advance(%L, %s, ''berlangsung'')', v_id2, v_ver + 7)) = 'YP001', '');
  r := pg_temp.bt_r(r, 'pimpinan memulai rapat', pg_temp.bt_try('mgr', format('select public.meeting_advance(%L, %s, ''berlangsung'')', v_id2, v_ver)) = '', '');
  select row_version into v_ver from public.meetings where id = v_id2;
  r := pg_temp.bt_r(r, 'peserta tidak dapat ditambah setelah rapat dimulai', pg_temp.bt_try('notetaker', format('select public.meeting_save_roster(%L, %s, %L::jsonb)', v_id2, v_ver, (select jsonb_agg(jsonb_build_object('user_id', pg_temp.bt_id(k), 'attendance_status', 'Hadir')) from unnest(array['mgr','notetaker','staff','outsider']) as k))) <> '', '');
  r := pg_temp.bt_r(r, 'notulis tidak dapat mengisi kehadiran orang lain (42501, migrasi M110)', pg_temp.bt_try('notetaker', format('select public.meeting_save_roster(%L, %s, %L::jsonb)', v_id2, v_ver, (select jsonb_agg(jsonb_build_object('user_id', pg_temp.bt_id(k), 'attendance_status', 'Hadir')) from unnest(array['mgr','notetaker','staff']) as k))) = '42501', '');
  r := pg_temp.bt_r(r, 'penanggung jawab mengisi kehadiran rapat berlangsung', pg_temp.bt_try('mgr', format('select public.meeting_save_roster(%L, %s, %L::jsonb)', v_id2, v_ver, (select jsonb_agg(jsonb_build_object('user_id', pg_temp.bt_id(k), 'attendance_status', 'Hadir')) from unnest(array['mgr','notetaker','staff']) as k))) = '', '');
  select row_version into v_ver from public.meetings where id = v_id2;
  r := pg_temp.bt_r(r, 'pimpinan menyelesaikan rapat', pg_temp.bt_try('mgr', format('select public.meeting_advance(%L, %s, ''selesai'')', v_id2, v_ver)) = '', '');
  select count(*) into v_n from public.meetings where id = v_id2 and status = 'selesai';
  r := pg_temp.bt_r(r, 'status tersimpan selesai', v_n = 1, v_n::text);

  -- 10c. ganti notulis setelah rapat selesai (migrasi 15)
  select row_version into v_ver from public.meetings where id = v_id2;
  r := pg_temp.bt_r(r, 'notulis tidak boleh mengganti notulis (42501)', pg_temp.bt_try('notetaker', format('select public.meeting_set_notetaker(%L, %s, %L)', v_id2, v_ver, pg_temp.bt_id('staff'))) = '42501', '');
  r := pg_temp.bt_r(r, 'notulis yang sama ditolak (22023)', pg_temp.bt_try('mgr', format('select public.meeting_set_notetaker(%L, %s, %L)', v_id2, v_ver, pg_temp.bt_id('notetaker'))) = '22023', '');
  r := pg_temp.bt_r(r, 'pengelola mengganti notulis rapat selesai', pg_temp.bt_try('mgr', format('select public.meeting_set_notetaker(%L, %s, %L)', v_id2, v_ver, pg_temp.bt_id('staff'))) = '', '');
  select count(*) into v_n from public.meetings m join public.meeting_participants p on p.meeting_id = m.id and p.user_id = m.notetaker_id where m.id = v_id2 and m.notetaker_id = pg_temp.bt_id('staff');
  r := pg_temp.bt_r(r, 'notulis baru tersimpan dan menjadi peserta', v_n = 1, v_n::text);

  -- 11. audit dalam transaksi yang sama; rapat Rahasia memakai label netral
  select count(*) into v_n from public.audit_logs where object_type in ('Rapat', 'Peserta Rapat', 'Kehadiran Rapat') and at >= now() - interval '1 hour';
  r := pg_temp.bt_r(r, 'audit tertulis untuk buat, ubah, peserta, kehadiran, batal (>= 5)', v_n >= 5, v_n::text);
  perform pg_temp.bt_become('mgr');
  execute replace(replace(v_call, quote_literal(v_req), quote_literal(gen_random_uuid())), '''internal''', '''rahasia''') into v_id2;
  reset role;
  select count(*) into v_n from public.audit_logs where object_type = 'Rapat' and object_label = 'Rapat Rahasia';
  r := pg_temp.bt_r(r, 'audit rapat Rahasia memakai label netral (judul tidak bocor)', v_n >= 1 and not exists (select 1 from public.audit_logs where summary like '%Uji Perilaku%' and object_label = 'Rapat Rahasia'), v_n::text);
  r := pg_temp.bt_r(r, 'pembuat rapat Rahasia yang tidak terlibat diterima sebagai penanggung jawab (migrasi 21)', pg_temp.bt_try('mgr', format($f$select public.meeting_create(null, 'Rapat Rahasia Uji', null, 'koordinasi', %L, 'rahasia', 'luring', 'A', null, '2026-12-10T09:00:00+07:00', '2026-12-10T11:00:00+07:00', %L, null, null, '{}'::uuid[], '[{"topic":"Satu"}]'::jsonb)$f$, v_node, pg_temp.bt_id('notetaker'))) = '', '');
  select count(*) into v_n from public.meeting_managers where user_id = pg_temp.bt_id('mgr') and meeting_id = v_id2;
  r := pg_temp.bt_r(r, 'pembuat tercatat sebagai penanggung jawab', v_n = 1, v_n::text);

  -- 12. audit izin akses (migrasi 11): Rahasia = label netral; Umum/Internal tetap judul; metadata aman; tanpa judul pada audit
  insert into public.meeting_access (meeting_id, user_id, granted_by) values (v_id2, pg_temp.bt_id('outsider'), pg_temp.bt_id('mgr'));
  select object_label, action, summary, changes::text into v_lbl, v_act, v_sum, v_chg from public.audit_logs where object_type = 'Akses Rapat' order by id desc limit 1;
  r := pg_temp.bt_r(r, 'audit pemberian izin akses rapat Rahasia memakai label netral', v_lbl = 'Rapat Rahasia' and v_act = 'Beri akses rapat', coalesce(v_lbl, 'null'));
  r := pg_temp.bt_r(r, 'audit izin akses rapat Rahasia tidak memuat judul pada label, ringkasan, maupun perubahan', position('Uji Perilaku' in coalesce(v_lbl, '') || ' ' || coalesce(v_sum, '') || ' ' || coalesce(v_chg, '')) = 0, '');
  r := pg_temp.bt_r(r, 'audit izin akses memuat klasifikasi sebagai metadata aman dan tetap mencatat penerima', v_chg like '%"klasifikasi"%' and v_chg like '%rahasia%' and v_chg like '%"pengguna"%' and v_sum like '%Uji outsider%', '');
  delete from public.meeting_access where meeting_id = v_id2 and user_id = pg_temp.bt_id('outsider');
  select object_label, action, summary, changes::text into v_lbl, v_act, v_sum, v_chg from public.audit_logs where object_type = 'Akses Rapat' order by id desc limit 1;
  r := pg_temp.bt_r(r, 'audit pencabutan izin akses rapat Rahasia memakai label netral tanpa judul', v_lbl = 'Rapat Rahasia' and v_act = 'Cabut akses rapat' and position('Uji Perilaku' in coalesce(v_lbl, '') || ' ' || coalesce(v_sum, '') || ' ' || coalesce(v_chg, '')) = 0, coalesce(v_lbl, 'null'));
  v_title := (select title from public.meetings where id = v_id);
  insert into public.meeting_access (meeting_id, user_id, granted_by) values (v_id, pg_temp.bt_id('outsider'), pg_temp.bt_id('mgr'));
  select object_label into v_lbl from public.audit_logs where object_type = 'Akses Rapat' order by id desc limit 1;
  r := pg_temp.bt_r(r, 'audit izin akses rapat Internal tetap memakai judul rapat (perilaku lama terjaga)', v_lbl = v_title and v_lbl <> 'Rapat Rahasia', coalesce(v_lbl, 'null'));

  return r;
end
$suite$;

select pg_temp.bt_run('05-meetings', 'pg_temp.suite_meetings');

-- ===== 06-minutes-approval =====
-- =====================================================================
-- Verifikasi modul 06-minutes-approval (draf notulen).
-- Prasyarat: modul 00, 01, 02, 04, 05. Uji perilaku selalu dibatalkan; tidak ada data uji tersimpan.
-- =====================================================================


select pg_temp.q('06-minutes-approval', 'structure', 'tabel meeting_minutes dan minute_events ber-RLS', $$ (select bool_and(relrowsecurity) from pg_class where oid in ('public.meeting_minutes'::regclass, 'public.minute_events'::regclass)) $$);
select pg_temp.q('06-minutes-approval', 'structure', 'klien hanya membaca; anon tanpa akses', $$ not has_table_privilege('authenticated', 'public.meeting_minutes', 'insert') and not has_table_privilege('authenticated', 'public.meeting_minutes', 'update') and not has_table_privilege('authenticated', 'public.minute_events', 'insert') and not has_table_privilege('anon', 'public.meeting_minutes', 'select') $$);
select pg_temp.q('06-minutes-approval', 'structure', 'minute_save_draft: SECURITY DEFINER, search_path kosong, hanya authenticated', $$ (select p.prosecdef and coalesce(p.proconfig @> array['search_path=""'], false) from pg_proc p where p.oid = 'public.minute_save_draft(uuid,integer,jsonb)'::regprocedure) and has_function_privilege('authenticated', 'public.minute_save_draft(uuid,integer,jsonb)', 'execute') and not has_function_privilege('anon', 'public.minute_save_draft(uuid,integer,jsonb)', 'execute') $$);

create or replace function pg_temp.suite_minutes() returns jsonb language plpgsql as $suite$
declare v_seed text; r jsonb := '[]'; v_node uuid; v_id uuid; v_n bigint; v_call text;
begin
  select id into v_node from public.org_nodes where code = 'PRG';
  perform pg_temp.bt_user('mgr', 'manager', 'PRG', 'Manager');
  perform pg_temp.bt_user('notetaker', 'notulis', 'PRG', 'Staff');
  perform pg_temp.bt_user('staff', 'staff', 'PRG', 'Staff');
  perform pg_temp.bt_user('outsider', 'staff', 'WKF', 'Staff');
  v_seed := format($f$select public.meeting_create(null, 'Rapat Uji Verifikasi', null, 'koordinasi', %L, 'rahasia', 'luring', 'Ruang A', null,
      '2026-12-10T09:00:00+07:00', '2026-12-10T11:00:00+07:00', %L, %L, null, %L::uuid[], '[{"topic":"Pembukaan"}]'::jsonb)$f$,
      v_node, pg_temp.bt_id('mgr'), pg_temp.bt_id('notetaker'), '{' || pg_temp.bt_id('staff') || '}');
  perform pg_temp.bt_become('mgr'); execute v_seed into v_id; reset role;
  -- Notulis harus tercatat hadir sebelum menulis notulen.
  update public.meeting_participants set attendance_status = 'Hadir' where meeting_id = v_id and user_id = pg_temp.bt_id('notetaker');

  v_call := 'select public.minute_save_draft(' || quote_literal(v_id) || ', %s, ''{"agendaNotes":[{"agendaOrder":1,"discussion":"PENANDA-ISI"}],"conclusion":"PENANDA-ISI"}'')';
  r := pg_temp.bt_r(r, 'pengelola yang bukan notulis ditolak (42501)', pg_temp.bt_try('mgr', format(v_call, 0)) = '42501', '');
  r := pg_temp.bt_r(r, 'pihak luar: rapat tidak ditemukan (P0002)', pg_temp.bt_try('outsider', format(v_call, 0)) = 'P0002', '');
  r := pg_temp.bt_r(r, 'notulis menyimpan draf', pg_temp.bt_try('notetaker', format(v_call, 0)) = '', '');
  r := pg_temp.bt_r(r, 'versi lama ditolak (YP001)', pg_temp.bt_try('notetaker', format(v_call, 0)) = 'YP001', '');
  v_n := pg_temp.bt_scalar('notetaker', format('select count(*) from public.meeting_minutes where meeting_id = %L', v_id));
  r := pg_temp.bt_r(r, 'notulis membaca draf', v_n = 1, v_n::text);
  v_n := pg_temp.bt_scalar('staff', format('select count(*) from public.meeting_minutes where meeting_id = %L', v_id));
  r := pg_temp.bt_r(r, 'undangan yang belum tercatat hadir tidak membaca draf Rahasia', v_n = 0, v_n::text);
  v_n := pg_temp.bt_scalar('outsider', format('select count(*) from public.meeting_minutes where meeting_id = %L', v_id));
  r := pg_temp.bt_r(r, 'pihak luar tidak membaca draf Rahasia', v_n = 0, v_n::text);
  select count(*) into v_n from public.audit_logs where object_type = 'Notulen' and object_label = 'Rapat Rahasia' and (summary || coalesce(changes::text, '')) not like '%PENANDA%';
  r := pg_temp.bt_r(r, 'audit netral tanpa isi notulen', v_n >= 1, v_n::text);

  return r;
end
$suite$;

select pg_temp.bt_run('06-minutes-approval', 'pg_temp.suite_minutes');

-- ===== 08-notifications =====
-- =====================================================================
-- Verifikasi modul 08-notifications (notifikasi dalam aplikasi).
-- Prasyarat: modul 00, 01, 02, 04, 05. Uji perilaku selalu dibatalkan; tidak ada data uji tersimpan.
-- =====================================================================


select pg_temp.q('08-notifications', 'structure', 'tabel notifications dan notification_reads ber-RLS', $$ (select bool_and(relrowsecurity) from pg_class where oid in ('public.notifications'::regclass, 'public.notification_reads'::regclass)) $$);
select pg_temp.q('08-notifications', 'structure', 'klien hanya membaca; anon tanpa akses', $$ not has_table_privilege('authenticated', 'public.notifications', 'insert') and not has_table_privilege('authenticated', 'public.notifications', 'update') and not has_table_privilege('authenticated', 'public.notifications', 'delete') and not has_table_privilege('anon', 'public.notifications', 'select') $$);
select pg_temp.q('08-notifications', 'structure', 'pembantu notify_meeting tidak dapat dipanggil klien; notifications_set_read hanya authenticated', $$ not has_function_privilege('authenticated', 'public.notify_meeting(uuid,uuid[],text,text)', 'execute') and has_function_privilege('authenticated', 'public.notifications_set_read(text[],boolean)', 'execute') and not has_function_privilege('anon', 'public.notifications_set_read(text[],boolean)', 'execute') $$);

create or replace function pg_temp.suite_notifications() returns jsonb language plpgsql as $suite$
declare v_seed text; r jsonb := '[]'; v_node uuid; v_id uuid; v_n bigint; v_key text;
begin
  select id into v_node from public.org_nodes where code = 'PRG';
  perform pg_temp.bt_user('mgr', 'manager', 'PRG', 'Manager');
  perform pg_temp.bt_user('notetaker', 'notulis', 'PRG', 'Staff');
  perform pg_temp.bt_user('staff', 'staff', 'PRG', 'Staff');
  perform pg_temp.bt_user('outsider', 'staff', 'WKF', 'Staff');
  v_seed := format($f$select public.meeting_create(null, 'Rapat Uji Verifikasi', null, 'koordinasi', %L, 'rahasia', 'luring', 'Ruang A', null,
      '2026-12-10T09:00:00+07:00', '2026-12-10T11:00:00+07:00', %L, %L, null, %L::uuid[], '[{"topic":"Pembukaan"}]'::jsonb)$f$,
      v_node, pg_temp.bt_id('mgr'), pg_temp.bt_id('notetaker'), '{' || pg_temp.bt_id('staff') || '}');
  perform pg_temp.bt_become('mgr'); execute v_seed into v_id; reset role;

  select count(*) into v_n from public.notifications where meeting_id = v_id;
  r := pg_temp.bt_r(r, 'membuat rapat mengundang dua peserta (bukan pembuatnya)', v_n = 2, v_n::text);
  v_n := pg_temp.bt_scalar('staff', 'select count(*) from public.notifications');
  r := pg_temp.bt_r(r, 'penerima membaca miliknya saja', v_n = 1, v_n::text);
  v_n := pg_temp.bt_scalar('outsider', 'select count(*) from public.notifications');
  r := pg_temp.bt_r(r, 'pihak luar tidak membaca apa pun', v_n = 0, v_n::text);
  select id::text into v_key from public.notifications where meeting_id = v_id and recipient_id = pg_temp.bt_id('staff');
  v_n := pg_temp.bt_scalar('notetaker', format('select public.notifications_set_read(array[%L], true)', v_key));
  r := pg_temp.bt_r(r, 'tidak dapat menandai milik orang lain', v_n = 0, v_n::text);
  v_n := pg_temp.bt_scalar('staff', format('select public.notifications_set_read(array[%L], true)', v_key));
  r := pg_temp.bt_r(r, 'penerima menandai dibaca', v_n = 1, v_n::text);
  r := pg_temp.bt_r(r, 'tulis langsung ditolak (42501)', pg_temp.bt_try('staff', 'delete from public.notifications') = '42501', '');
  perform pg_temp.bt_become('mgr'); perform public.meeting_cancel(v_id, 1, 'Narasumber berhalangan'); reset role;
  select count(*) into v_n from public.notifications where meeting_id = v_id and kind = 'dibatalkan';
  r := pg_temp.bt_r(r, 'pembatalan memberi tahu peserta', v_n = 2, v_n::text);

  return r;
end
$suite$;

select pg_temp.bt_run('08-notifications', 'pg_temp.suite_notifications');

-- ===== 07-decisions-actions =====
-- =====================================================================
-- Verifikasi modul 07-decisions-actions (Keputusan dan tindak lanjut): BELUM DIIMPLEMENTASIKAN di basis data.
-- Objek yang direncanakan: decisions, action_items, action_updates, assignment_history. Tidak ada pemeriksaan yang dapat dijalankan; modul dilaporkan NOT VERIFIED, bukan PASS.
-- =====================================================================


select pg_temp.chk('07-decisions-actions', 'structure', 'tabel tindak lanjut ada dengan RLS aktif',
  (select count(*) = 4 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname in ('action_items', 'action_supporters', 'action_updates', 'action_notes') and c.relrowsecurity), '');
select pg_temp.chk('07-decisions-actions', 'structure', 'klien tidak dapat menulis tabel tindak lanjut langsung',
  not exists (select 1 from information_schema.role_table_grants g where g.table_schema = 'public' and g.table_name like 'action_%' and g.grantee in ('anon', 'authenticated') and g.privilege_type <> 'SELECT'), '');
select pg_temp.chk('07-decisions-actions', 'structure', 'fungsi perintah hanya untuk pengguna masuk',
  (select count(*) = 8 and bool_and(has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute'))
     from pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname in ('action_create', 'action_progress', 'action_verify', 'action_reassign', 'action_cancel', 'action_add_note', 'action_people', 'action_visible_people')), '');
select pg_temp.chk('07-decisions-actions', 'structure', 'pembantu internal tidak dapat dipanggil klien',
  (select count(*) = 3 and not bool_or(has_function_privilege('authenticated', p.oid, 'execute'))
     from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('notify_action', 'action_audit', 'action_lock')), '');
select pg_temp.nv('07-decisions-actions', 'behavior', 'alur tugas', 'Diuji di tests/db/workflow.test.ts; belum ada suite perilaku di berkas ini.');

-- ===== 09-archive-retention =====
-- =====================================================================
-- Verifikasi modul 09-archive-retention (Arsip dan retensi): BELUM DIIMPLEMENTASIKAN di basis data.
-- Objek yang direncanakan: kebijakan retensi, penghapusan lunak, arsip. Tidak ada pemeriksaan yang dapat dijalankan; modul dilaporkan NOT VERIFIED, bukan PASS.
-- =====================================================================


select pg_temp.nv('09-archive-retention', 'structure', 'modul belum diimplementasikan di basis data', 'Tidak ada migrasi; lihat README modul untuk persyaratan, ketergantungan, dan keputusan yang menghambat.');

-- ===== 10-reporting-dashboards =====
-- =====================================================================
-- Verifikasi modul 10-reporting-dashboards (Pelaporan dan dasbor): BELUM DIIMPLEMENTASIKAN di basis data.
-- Objek yang direncanakan: tampilan/fungsi agregat laporan. Tidak ada pemeriksaan yang dapat dijalankan; modul dilaporkan NOT VERIFIED, bukan PASS.
-- =====================================================================


select pg_temp.nv('10-reporting-dashboards', 'structure', 'modul belum diimplementasikan di basis data', 'Tidak ada migrasi; lihat README modul untuk persyaratan, ketergantungan, dan keputusan yang menghambat.');

-- ===== RINGKASAN GLOBAL =====
-- Status modul: PASS (semua lolos), FAIL (ada yang gagal), PARTIAL (lolos tetapi ada NOT VERIFIED), NOT VERIFIED (tidak ada pemeriksaan yang dapat dijalankan).
select module,
       count(*) filter (where status = 'PASS')         as pass,
       count(*) filter (where status = 'FAIL')         as fail,
       count(*) filter (where status = 'NOT VERIFIED') as not_verified,
       case when count(*) filter (where status = 'FAIL') > 0 then 'FAIL'
            when count(*) filter (where status = 'PASS') = 0 then 'NOT VERIFIED'
            when count(*) filter (where status = 'NOT VERIFIED') > 0 then 'PARTIAL'
            else 'PASS' end as module_status,
       count(*) filter (where kind = 'structure') as structural_checks,
       count(*) filter (where kind = 'behavior')  as behavioral_checks
  from verify_results group by module order by min(n);
