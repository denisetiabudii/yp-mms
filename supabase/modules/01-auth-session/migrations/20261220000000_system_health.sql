-- =====================================================================
-- YP-MMS — pemeriksaan kesehatan sistem untuk Super Admin (PRD §9 Pemeliharaan; menyelesaikan butir "tidak dapat diverifikasi")
-- Prasyarat: pencarian terindeks (20261217000000), notifikasi terjadwal (20261219000000), penyapuan terjadwal (20261214000000).
--
-- system_health() hanya untuk Super Admin dan hanya-baca: melaporkan penjadwal (pg_cron), RLS pada seluruh tabel publik, tabel Realtime,
-- bucket penyimpanan, dan kelengkapan indeks pencarian. Tidak memuat data bisnis, rahasia, atau isi apa pun.
-- =====================================================================

begin;

create function public.system_health()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_out   jsonb := '{}'::jsonb;
  v_job   record;
  v_no_rls text[];
  v_rt    text[];
begin
  if not public.is_super_admin() or not public.is_session_valid() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  -- Penjadwal.
  if to_regclass('cron.job') is not null then
    execute 'select j.jobid, j.active, j.schedule from cron.job j where j.jobname = ''yp-maintenance-sweep'' limit 1' into v_job;
    v_out := v_out || jsonb_build_object('cron', jsonb_build_object(
      'installed', true,
      'job_active', coalesce(v_job.active, false),
      'schedule', v_job.schedule,
      'last_run', (select to_jsonb(d.start_time) from cron.job_run_details d where d.jobid = v_job.jobid order by d.start_time desc limit 1),
      'last_status', (select d.status from cron.job_run_details d where d.jobid = v_job.jobid order by d.start_time desc limit 1),
      'runs_24h', (select count(*) from cron.job_run_details d where d.jobid = v_job.jobid and d.start_time > now() - interval '24 hours'),
      'failed_24h', (select count(*) from cron.job_run_details d where d.jobid = v_job.jobid and d.start_time > now() - interval '24 hours' and d.status <> 'succeeded')));
  else
    v_out := v_out || jsonb_build_object('cron', jsonb_build_object('installed', false));
  end if;

  -- RLS pada seluruh tabel publik.
  select coalesce(array_agg(c.relname order by c.relname), '{}') into v_no_rls
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and not c.relrowsecurity;
  v_out := v_out || jsonb_build_object('rls', jsonb_build_object(
    'tables', (select count(*) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'),
    'without_rls', to_jsonb(v_no_rls)));

  -- Realtime.
  select coalesce(array_agg(p.tablename order by p.tablename), '{}') into v_rt from pg_publication_tables p where p.pubname = 'supabase_realtime' and p.schemaname = 'public';
  v_out := v_out || jsonb_build_object('realtime', to_jsonb(v_rt));

  -- Penyimpanan.
  if to_regclass('storage.buckets') is not null then
    v_out := v_out || jsonb_build_object('storage', jsonb_build_object(
      'attachments_bucket', exists (select 1 from storage.buckets where id = 'attachments'),
      'attachments_private', coalesce((select not b.public from storage.buckets b where b.id = 'attachments'), false)));
  else
    v_out := v_out || jsonb_build_object('storage', jsonb_build_object('attachments_bucket', false, 'attachments_private', false));
  end if;

  -- Indeks pencarian dan notifikasi terjadwal.
  v_out := v_out || jsonb_build_object(
    'search', jsonb_build_object(
      'meetings', (select count(*) from public.meetings where deleted_at is null),
      'indexed', (select count(*) from public.meeting_search s join public.meetings m on m.id = s.meeting_id where m.deleted_at is null)),
    'scheduled_notifications_24h', (select count(*) from public.notifications where kind in ('pengingat', 'deadline', 'terlambat', 'tindak-lanjut-kosong') and created_at > now() - interval '24 hours'));

  return v_out;
end;
$$;

revoke all on function public.system_health() from public, anon;
grant execute on function public.system_health() to authenticated;

commit;

-- =====================================================================
-- ROLLBACK MANUAL: drop function public.system_health().
-- =====================================================================
