-- =====================================================================
-- Verifikasi modul 04-audit-security (audit_logs hanya-tambah, write_audit, audit organisasi, jejak ekspor).
-- Prasyarat: modul 00, 01, 02. Uji perilaku selalu dibatalkan. Catatan: pemantauan keamanan independen BELUM ada di basis data
-- (lihat README); hanya audit bisnis yang diverifikasi di sini.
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

-- @module-report-begin
select module, kind, name, status, detail from verify_results where module = '04-audit-security' order by n;
-- @module-report-end
