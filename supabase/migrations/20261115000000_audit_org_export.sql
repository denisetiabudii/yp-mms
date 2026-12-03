-- =====================================================================
-- YP-MMS — Tahap 2c: Audit untuk perubahan organisasi dan ekspor audit log
-- Prasyarat: 20261114000000_audit_password_delete.sql (tabel audit_logs + write_audit()).
-- Jalankan di SQL Editor (seluruh file). File ini TIDAK membuat tabel; bila dashboard
-- menanyakan RLS, pilih "tanpa RLS". Tanpa "select ... into".
-- Tidak mengubah is_super_admin() maupun fungsi keamanan sesi.
--
-- Isi:
--  1. Trigger audit pada org_nodes: tambah, ubah nama/kode, aktifkan/nonaktifkan.
--     Node turunan yang ikut dinonaktifkan otomatis tidak dicatat satu-satu (1 entri untuk induknya).
--  2. Trigger audit pada positions: tambah dan hapus jabatan.
--  3. admin_log_audit_export(): mencatat bahwa audit log diekspor (audit atas audit).
-- =====================================================================

begin;

-- 1. Organisasi --------------------------------------------------------------
create or replace function public.org_nodes_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind    text := initcap(new.kind::text);
  v_parent  text;
  v_action  text := 'Ubah';
  v_summary text;
  v_changes jsonb := '[]'::jsonb;
begin
  if tg_op = 'INSERT' then
    v_parent := (select n.name from public.org_nodes n where n.id = new.parent_id);

    perform public.write_audit(
      'Buat', 'Organisasi', new.name,
      v_kind || ' ditambahkan' || coalesce(' di bawah ' || v_parent, '') || '.',
      null
    );

    return null;
  end if;

  -- Turunan yang dinonaktifkan oleh trigger cascade induknya berjalan di kedalaman trigger > 1.
  -- Cukup satu entri untuk induknya; tidak perlu satu entri per turunan.
  if pg_trigger_depth() > 1 then
    return null;
  end if;

  if new.name is distinct from old.name then
    v_changes := v_changes || jsonb_build_array(jsonb_build_object('field', 'Nama', 'before', old.name, 'after', new.name));
  end if;

  if new.code is distinct from old.code then
    v_changes := v_changes || jsonb_build_array(jsonb_build_object('field', 'Kode', 'before', old.code, 'after', new.code));
  end if;

  v_summary := v_kind || ' diubah.';

  if new.is_active is distinct from old.is_active then
    v_changes := v_changes || jsonb_build_array(jsonb_build_object(
      'field', 'Status',
      'before', case when old.is_active then 'Aktif' else 'Nonaktif' end,
      'after',  case when new.is_active then 'Aktif' else 'Nonaktif' end
    ));

    if new.is_active then
      v_action  := 'Aktifkan';
      v_summary := v_kind || ' diaktifkan kembali.';
    else
      v_action  := 'Nonaktifkan';
      v_summary := v_kind || ' dinonaktifkan beserta seluruh turunannya.';
    end if;
  end if;

  if jsonb_array_length(v_changes) = 0 then
    return null;
  end if;

  perform public.write_audit(v_action, 'Organisasi', new.name, v_summary, v_changes);

  return null;
end;
$$;

create trigger org_nodes_audit
  after insert or update on public.org_nodes
  for each row execute function public.org_nodes_audit();

-- 2. Jabatan -------------------------------------------------------------------
create or replace function public.positions_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform public.write_audit('Buat', 'Organisasi', new.name, 'Jabatan ditambahkan.', null);
  elsif tg_op = 'DELETE' then
    perform public.write_audit('Hapus', 'Organisasi', old.name, 'Jabatan dihapus.', null);
  end if;

  return null;
end;
$$;

create trigger positions_audit
  after insert or delete on public.positions
  for each row execute function public.positions_audit();

-- 3. Catat ekspor audit log ----------------------------------------------------
-- Dipanggil Server Action/route ekspor SEBELUM data dikirim ke pengguna.
create or replace function public.admin_log_audit_export(p_rows integer, p_filters text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  perform public.write_audit(
    'Ekspor', 'Audit log', 'Audit Log',
    'Audit log diekspor ke CSV (' || coalesce(p_rows, 0) || ' baris). Filter: ' || left(coalesce(nullif(btrim(p_filters), ''), '(tanpa filter)'), 200),
    null
  );
end;
$$;

revoke execute on function public.admin_log_audit_export(integer, text) from public, anon;
grant  execute on function public.admin_log_audit_export(integer, text) to authenticated;

-- Fungsi trigger tidak untuk dipanggil langsung
revoke execute on function public.org_nodes_audit() from public, anon, authenticated;
revoke execute on function public.positions_audit() from public, anon, authenticated;

commit;

-- =====================================================================
-- ROLLBACK (jalankan terpisah):
--   begin;
--   drop trigger  if exists positions_audit on public.positions;
--   drop trigger  if exists org_nodes_audit on public.org_nodes;
--   drop function if exists public.admin_log_audit_export(integer, text);
--   drop function if exists public.positions_audit();
--   drop function if exists public.org_nodes_audit();
--   commit;
-- =====================================================================
