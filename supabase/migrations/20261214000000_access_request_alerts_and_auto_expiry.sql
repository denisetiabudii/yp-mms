-- =====================================================================
-- YP-MMS — pemberitahuan real-time permintaan akses untuk Super Admin dan kedaluwarsa otomatis akses sementara
-- Prasyarat: 20261213000000 (temp_access, work_drafts).
--
--   * temp_access masuk publikasi Realtime. Super Admin (RLS: temp_access_select) menerima permintaan baru dan keputusan
--     tanpa memuat ulang halaman. Pengguna lain tidak menerima baris orang lain (RLS dievaluasi Realtime per pelanggan).
--   * temp_access_pending(): jumlah permintaan yang menunggu keputusan; hanya bermakna bagi Super Admin (selain itu 0).
--   * yp_maintenance_sweep(): penyapuan terpusat (akses sementara kedaluwarsa + draf kedaluwarsa), idempotent dan aman
--     dijalankan serentak (temp_access_sweep memakai FOR UPDATE SKIP LOCKED). Dipanggil penjadwal dan, sebagai cadangan,
--     saat halaman terkait dibuka.
--   * Penjadwal pg_cron setiap menit BILA ekstensi tersedia. Akses sendiri tetap berhenti tepat pada expires_at
--     (diperiksa saat dipakai di can_view_meeting); penjadwal hanya menutup status dan menulis audit "berakhir" (pelaku Sistem)
--     paling lambat sekitar satu menit kemudian. Tanpa pg_cron, migrasi tetap berhasil dan penyapuan berjalan saat halaman dibuka.
-- =====================================================================

begin;

do $pub$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'temp_access') then
    alter publication supabase_realtime add table public.temp_access;
  end if;
end
$pub$;

create index work_drafts_expiry_idx on public.work_drafts (expires_at) where status = 'active';

create function public.temp_access_pending()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case when public.is_super_admin() and public.is_session_valid()
              then (select count(*)::integer from public.temp_access t where t.status = 'requested')
              else 0 end;
$$;

revoke all on function public.temp_access_pending() from public, anon;
grant execute on function public.temp_access_pending() to authenticated;

create function public.yp_maintenance_sweep()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_access integer := public.temp_access_sweep();
  v_drafts integer := public.work_drafts_sweep();
begin
  return jsonb_build_object('temp_access_expired', v_access, 'drafts_expired', v_drafts);
end;
$$;

revoke all on function public.yp_maintenance_sweep() from public, anon, authenticated;
grant execute on function public.yp_maintenance_sweep() to service_role;

-- Penjadwal: hanya bila ekstensi tersedia di server ini; kegagalan tidak menggagalkan migrasi.
do $cron$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    begin
      create extension if not exists pg_cron;
      perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'yp-maintenance-sweep';
      perform cron.schedule('yp-maintenance-sweep', '* * * * *', 'select public.yp_maintenance_sweep()');
    exception when others then
      raise notice 'pg_cron tidak dapat diaktifkan (%). Penyapuan tetap berjalan saat halaman terkait dibuka.', sqlerrm;
    end;
  end if;
end
$cron$;

commit;

-- =====================================================================
-- ROLLBACK MANUAL: select cron.unschedule('yp-maintenance-sweep') (bila ada); drop function public.yp_maintenance_sweep(),
--   public.temp_access_pending(); drop index public.work_drafts_expiry_idx;
--   alter publication supabase_realtime drop table public.temp_access. Ekstensi pg_cron boleh dibiarkan.
-- =====================================================================
