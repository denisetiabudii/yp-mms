-- =====================================================================
-- Verifikasi modul 05-meetings (rapat, peserta, kehadiran, agenda, izin akses, jalur tulis, direktori orang).
-- Prasyarat: modul 00, 01, 02, 04 dan migrasi modul ini (8, 9, 10). Uji perilaku selalu dibatalkan; tidak ada data uji tersimpan.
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

-- @module-report-begin
select module, kind, name, status, detail from verify_results where module = '05-meetings' order by n;
-- @module-report-end
