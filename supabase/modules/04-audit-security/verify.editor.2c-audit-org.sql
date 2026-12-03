-- =====================================================================
-- Verifikasi Tahap 2c. Jalankan SETELAH 20261115000000_audit_org_export.sql.
-- Memerlukan: minimal satu Super Admin aktif, data awal organisasi (tahap 1), tabel audit_logs.
-- Sesi tiruan menyertakan 'iat' (kompatibel dengan account_security). Semua perubahan dibatalkan otomatis.
-- Tanpa "select ... into". Hasil akhir: 'SEMUA PENGUJIAN TAHAP 2C LOLOS'.
-- =====================================================================

-- 1. Perubahan organisasi tercatat; turunan yang ikut nonaktif TIDAK dicatat satu-satu ----------
do $$
declare
  v_admin uuid; v_laz uuid; v_before bigint; v_n bigint; v_new uuid;
begin
  v_admin := (select id from public.profiles where role = 'super_admin' and is_active order by created_at limit 1);
  v_laz   := (select id from public.org_nodes where kind = 'unit' and code = 'LAZ');
  if v_admin is null or v_laz is null then raise exception 'GAGAL: prasyarat (admin atau unit LAZ) tidak ada'; end if;

  begin
    perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated', 'iat', extract(epoch from now())::bigint)::text, true);

    -- tambah departemen => 1 entri 'Buat'
    v_before := (select count(*) from public.audit_logs);
    v_new := gen_random_uuid();
    insert into public.org_nodes (id, parent_id, kind, name, code) values (v_new, v_laz, 'departemen', 'Departemen Uji Audit', 'UJI');
    v_n := (select count(*) from public.audit_logs) - v_before;
    if v_n <> 1 then raise exception 'GAGAL: tambah node menulis % entri audit (seharusnya 1)', v_n; end if;
    if not exists (select 1 from public.audit_logs a where a.action = 'Buat' and a.object_type = 'Organisasi'
                   and a.object_label = 'Departemen Uji Audit' and a.actor_id = v_admin and a.summary like '%di bawah LAZ Yuk Peduli%') then
      raise exception 'GAGAL: isi audit penambahan node tidak sesuai';
    end if;

    -- ubah nama => 1 entri 'Ubah' dengan before/after
    v_before := (select count(*) from public.audit_logs);
    update public.org_nodes set name = 'Departemen Uji Audit 2' where id = v_new;
    v_n := (select count(*) from public.audit_logs) - v_before;
    if v_n <> 1 then raise exception 'GAGAL: ubah nama menulis % entri (seharusnya 1)', v_n; end if;
    if not exists (select 1 from public.audit_logs a where a.action = 'Ubah' and a.object_label = 'Departemen Uji Audit 2'
                   and a.changes -> 0 ->> 'field' = 'Nama' and a.changes -> 0 ->> 'before' = 'Departemen Uji Audit') then
      raise exception 'GAGAL: isi audit ubah nama tidak sesuai';
    end if;

    -- pembaruan tanpa perubahan bermakna (hanya sort_order) => tidak ada entri
    v_before := (select count(*) from public.audit_logs);
    update public.org_nodes set sort_order = sort_order + 1 where id = v_new;
    if (select count(*) from public.audit_logs) <> v_before then
      raise exception 'GAGAL: perubahan sort_order saja seharusnya tidak dicatat';
    end if;

    -- nonaktifkan LAZ (punya 6 turunan: 5 departemen + departemen uji) => TEPAT 1 entri 'Nonaktifkan'
    v_before := (select count(*) from public.audit_logs);
    update public.org_nodes set is_active = false where id = v_laz;
    v_n := (select count(*) from public.audit_logs) - v_before;
    if v_n <> 1 then raise exception 'GAGAL: nonaktif berantai menulis % entri (seharusnya 1, bukan satu per turunan)', v_n; end if;
    if not exists (select 1 from public.audit_logs a where a.action = 'Nonaktifkan' and a.object_label = 'LAZ Yuk Peduli'
                   and a.summary like '%beserta seluruh turunannya%') then
      raise exception 'GAGAL: isi audit nonaktif berantai tidak sesuai';
    end if;

    -- aktifkan kembali LAZ => 1 entri 'Aktifkan'
    v_before := (select count(*) from public.audit_logs);
    update public.org_nodes set is_active = true where id = v_laz;
    if (select count(*) from public.audit_logs) - v_before <> 1
       or not exists (select 1 from public.audit_logs a where a.action = 'Aktifkan' and a.object_label = 'LAZ Yuk Peduli') then
      raise exception 'GAGAL: pengaktifan kembali tidak tercatat tepat 1 entri';
    end if;

    raise exception 'ROLLBACK_UJI';
  exception when others then
    if sqlerrm <> 'ROLLBACK_UJI' then raise; end if;
  end;

  raise notice 'OK: audit organisasi (buat, ubah, nonaktif berantai = 1 entri, aktifkan, tanpa perubahan = tidak dicatat)';
end $$;

-- 2. Jabatan: tambah dan hapus tercatat ------------------------------------------------------------
do $$
declare v_admin uuid; v_before bigint; v_pos uuid := gen_random_uuid();
begin
  v_admin := (select id from public.profiles where role = 'super_admin' and is_active order by created_at limit 1);

  begin
    perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated', 'iat', extract(epoch from now())::bigint)::text, true);

    v_before := (select count(*) from public.audit_logs);
    insert into public.positions (id, name) values (v_pos, 'Jabatan Uji Audit');
    delete from public.positions where id = v_pos;

    if (select count(*) from public.audit_logs) - v_before <> 2 then
      raise exception 'GAGAL: tambah+hapus jabatan menulis % entri (seharusnya 2)', (select count(*) from public.audit_logs) - v_before;
    end if;
    if not exists (select 1 from public.audit_logs a where a.action = 'Buat' and a.object_label = 'Jabatan Uji Audit')
       or not exists (select 1 from public.audit_logs a where a.action = 'Hapus' and a.object_label = 'Jabatan Uji Audit') then
      raise exception 'GAGAL: isi audit jabatan tidak sesuai';
    end if;

    raise exception 'ROLLBACK_UJI';
  exception when others then
    if sqlerrm <> 'ROLLBACK_UJI' then raise; end if;
  end;

  raise notice 'OK: audit jabatan (tambah dan hapus)';
end $$;

-- 3. Catat ekspor: hanya Super Admin; entri tercatat ----------------------------------------------
do $$
declare v_admin uuid; v_before bigint; msg text;
begin
  v_admin := (select id from public.profiles where role = 'super_admin' and is_active order by created_at limit 1);

  begin
    -- bukan admin (pengguna acak) => ditolak
    perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated', 'iat', extract(epoch from now())::bigint)::text, true);
    msg := null;
    begin perform public.admin_log_audit_export(10, 'uji');
    exception when others then msg := sqlerrm; end;
    if msg is null or position('Tidak berwenang' in msg) = 0 then
      raise exception 'GAGAL: ekspor oleh bukan admin — hasil: %', coalesce(msg, 'DITERIMA (seharusnya ditolak)');
    end if;

    -- admin => tercatat
    perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated', 'iat', extract(epoch from now())::bigint)::text, true);
    v_before := (select count(*) from public.audit_logs);
    perform public.admin_log_audit_export(42, 'aksi=Hapus; dari=2026-11-01');
    if (select count(*) from public.audit_logs) - v_before <> 1
       or not exists (select 1 from public.audit_logs a where a.action = 'Ekspor' and a.object_type = 'Audit log'
                      and a.summary like '%42 baris%' and a.summary like '%aksi=Hapus%') then
      raise exception 'GAGAL: ekspor tidak tercatat dengan isi yang benar';
    end if;

    raise exception 'ROLLBACK_UJI';
  exception when others then
    if sqlerrm <> 'ROLLBACK_UJI' then raise; end if;
  end;

  raise notice 'OK: pencatatan ekspor audit log';
end $$;

-- 4. Hak eksekusi ----------------------------------------------------------------------------------------
do $$
declare bad text;
begin
  bad := (
    select string_agg(f, ', ')
      from unnest(array['public.admin_log_audit_export(integer, text)']) as f
     where has_function_privilege('anon', f, 'execute')
  );
  if bad is not null then raise exception 'GAGAL: anon bisa mengeksekusi: %', bad; end if;

  if has_function_privilege('authenticated', 'public.org_nodes_audit()', 'execute')
     or has_function_privilege('authenticated', 'public.positions_audit()', 'execute') then
    raise exception 'GAGAL: fungsi trigger audit bisa dipanggil langsung oleh klien';
  end if;

  raise notice 'OK: hak eksekusi fungsi audit';
end $$;

select 'SEMUA PENGUJIAN TAHAP 2C LOLOS' as hasil;
