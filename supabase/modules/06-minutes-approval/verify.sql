-- =====================================================================
-- Verifikasi modul 06-minutes-approval (draf notulen).
-- Prasyarat: modul 00, 01, 02, 04, 05. Uji perilaku selalu dibatalkan; tidak ada data uji tersimpan.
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

-- @module-report-begin
select module, kind, name, status, detail from verify_results where module = '06-minutes-approval' order by n;
-- @module-report-end
