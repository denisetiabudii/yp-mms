-- =====================================================================
-- Audit log per unit (rancangan 3.3 / keputusan pemilik: "Super Admin Unit melihat audit kejadian di unitnya"). Sebelumnya audit_logs hanya dapat dibaca Super Admin
-- Grup dan Auditor (M60 gagal-tertutup menutup Super Admin Unit).
--  * Kolom baru audit_logs.scope_nodes: node organisasi yang disentuh kejadian, dicatat SAAT kejadian (rekam jejak tidak berubah bila orang dipindahkan).
--    Diisi pemicu dari: penugasan pelaku, penugasan akun sasaran (target_user_id), rapat sasaran (node pemilik rapat), dan node sasaran (entity_id).
--  * Super Admin Unit membaca baris yang scope_nodes-nya beririsan dengan node yang ia kelola (my_admin_nodes: cakupan beserta turunannya).
--    Super Admin Grup dan Auditor tetap melihat semuanya. Baris lama (sebelum migrasi ini) tidak diubah: audit hanya-tambah; scope_nodes kosong, jadi hanya
--    terlihat oleh Super Admin Grup dan Auditor.
--  * Ekspor CSV terbuka bagi Super Admin Unit; isinya tetap hanya baris yang boleh ia baca (kebijakan baris), dan ekspor tetap dicatat lebih dulu.
--  * Keterbatasan yang disengaja: kejadian tanpa pelaku atau sasaran yang bernode (mis. pengaturan global) hanya terlihat oleh Super Admin Grup dan Auditor.
-- =====================================================================

begin;

alter table public.audit_logs add column scope_nodes uuid[];

create index audit_logs_scope_idx on public.audit_logs using gin (scope_nodes);

-- Node yang disentuh sebuah kejadian. Berjalan setelah audit_logs_enrich_insert (urutan nama pemicu), yang mengisi entity_id dan target_user_id.
create function public.audit_logs_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.scope_nodes := coalesce(new.scope_nodes, (
    select array_agg(distinct x.n)
      from (
        select ua.org_node_id as n from public.user_assignments ua where ua.user_id = new.actor_id
        union
        select ua.org_node_id from public.user_assignments ua where ua.user_id = new.target_user_id
        union
        select m.org_node_id from public.meetings m where m.id::text = new.entity_id
        union
        select o.id from public.org_nodes o where o.id::text = new.entity_id
      ) x));

  return new;
end;
$$;

create trigger audit_logs_scope_insert
  before insert on public.audit_logs
  for each row execute function public.audit_logs_scope();

-- Apakah kejadian menyentuh node yang dikelola pemanggil (Super Admin Unit atau turunan; Super Admin Grup mencakup seluruh pohon).
create function public.audit_in_my_scope(p_nodes uuid[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    p_nodes is not null and public.is_any_super_admin()
      and exists (select 1 from public.my_admin_nodes() n where n = any (p_nodes)),
    false);
$$;

revoke all on function public.audit_in_my_scope(uuid[]) from public, anon;
grant execute on function public.audit_in_my_scope(uuid[]) to authenticated;

alter policy "audit_logs_select_admin" on public.audit_logs
  using ((select public.is_super_admin()) or (select public.is_auditor()) or public.audit_in_my_scope(scope_nodes));

-- Ekspor: Super Admin (Grup atau Unit) atau Auditor. Baris yang diekspor dibatasi kebijakan baris di atas.
create or replace function public.admin_log_audit_export(p_rows integer, p_filters text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (public.is_any_super_admin() or public.is_auditor()) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  perform public.write_audit(
    'Ekspor', 'Audit log', 'Audit Log',
    'Audit log diekspor ke CSV (' || coalesce(p_rows, 0) || ' baris). Filter: ' || left(coalesce(nullif(btrim(p_filters), ''), '(tanpa filter)'), 200),
    null
  );
end;
$$;

commit;

-- =====================================================================
-- ROLLBACK (manual): begin; alter policy "audit_logs_select_admin" on public.audit_logs using ((select public.is_super_admin()) or (select public.is_auditor()));
--   drop trigger audit_logs_scope_insert on public.audit_logs; drop function public.audit_logs_scope(), public.audit_in_my_scope(uuid[]);
--   drop index public.audit_logs_scope_idx; alter table public.audit_logs drop column scope_nodes;
--   admin_log_audit_export kembali seperti 20261223000000 (is_super_admin() or is_auditor()); commit;
-- =====================================================================
