-- =====================================================================
-- Verifikasi modul 02-organization (struktur organisasi, jabatan, penugasan, pengaturan aplikasi, cakupan akses).
-- Prasyarat: modul 00-platform dan 01-auth-session. Uji perilaku selalu dibatalkan.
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

-- @module-report-begin
select module, kind, name, status, detail from verify_results where module = '02-organization' order by n;
-- @module-report-end
