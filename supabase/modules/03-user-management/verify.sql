-- =====================================================================
-- Verifikasi modul 03-user-management (fungsi administrasi pengguna, peran, status, penugasan, penghapusan, undangan).
-- Prasyarat: modul 00, 01, 02, dan 04 (fungsi admin_* aktif didefinisikan ulang oleh migrasi 04-audit-security; lihat README).
-- Uji perilaku selalu dibatalkan.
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

-- @module-report-begin
select module, kind, name, status, detail from verify_results where module = '03-user-management' order by n;
-- @module-report-end
