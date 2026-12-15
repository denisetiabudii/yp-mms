-- =====================================================================
-- Ringkasan pagi (2026-12-15). Tiap pukul 07.00 WIB, pengguna alur kerja yang punya sesuatu hari itu mendapat satu
-- notifikasi: rapat hari ini, tugas jatuh tempo atau terlambat, notulen menunggu tinjauan, dan verifikasi menunggu.
-- Hanya jumlah, tanpa judul (aman untuk rapat Rahasia). Paling banyak satu per orang per hari.
-- Prasyarat: 20270125000000 (judul dan tautan notifikasi), 20261214000000 (pg_cron).
-- =====================================================================

begin;

create function public.yp_morning_digest()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Jakarta')::date;
  v_count integer;
begin
  -- Ringkasan hari-hari sebelumnya ditandai sudah dibaca supaya tidak menumpuk di lonceng.
  update public.notifications n set read_at = now()
   where n.title = 'Ringkasan hari ini' and n.read_at is null and (n.created_at at time zone 'Asia/Jakarta')::date < v_today;

  insert into public.notifications (recipient_id, kind, entity_type, message, title, links)
  select d.id, 'permintaan', 'akses',
         'Hari ini: ' || concat_ws(', ',
           case when d.meetings > 0 then d.meetings || ' rapat' end,
           case when d.tasks > 0 then d.tasks || ' tugas jatuh tempo atau terlambat' end,
           case when d.reviews > 0 then d.reviews || ' notulen menunggu tinjauan' end,
           case when d.checks > 0 then d.checks || ' tugas menunggu verifikasi' end) || '.',
         'Ringkasan hari ini',
         jsonb_build_array(jsonb_build_object('label', 'Buka Dasbor', 'href', '/dashboard'))
    from (
      select p.id,
             (select count(*) from public.meetings m
               where m.deleted_at is null and m.status = 'dijadwalkan' and (m.starts_at at time zone 'Asia/Jakarta')::date = v_today
                 and (m.leader_id = p.id or m.notetaker_id = p.id or exists (select 1 from public.meeting_participants mp where mp.meeting_id = m.id and mp.user_id = p.id))) as meetings,
             (select count(*) from public.action_items a
               where a.pic_id = p.id and a.status in ('belum_dimulai', 'berjalan') and (a.deadline_at at time zone 'Asia/Jakarta')::date <= v_today) as tasks,
             (select count(*) from public.meeting_minutes mm join public.meetings m on m.id = mm.meeting_id
               where mm.status = 'menunggu_review' and m.deleted_at is null and m.leader_id = p.id) as reviews,
             (select count(*) from public.action_items a where a.verifier_id = p.id and a.status = 'menunggu_verifikasi') as checks
        from public.profiles p
       where p.is_active and p.role <> 'super_admin'
    ) d
   where d.meetings + d.tasks + d.reviews + d.checks > 0
     and not exists (
       select 1 from public.notifications n
        where n.recipient_id = d.id and n.title = 'Ringkasan hari ini' and (n.created_at at time zone 'Asia/Jakarta')::date = v_today
     );

  get diagnostics v_count = row_count;

  return v_count;
end;
$$;

revoke all on function public.yp_morning_digest() from public, anon, authenticated;

-- 00.00 UTC = 07.00 WIB.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'yp-morning-digest';
    perform cron.schedule('yp-morning-digest', '0 0 * * *', 'select public.yp_morning_digest()');
  end if;
end $$;

commit;

-- =====================================================================
-- ROLLBACK (manual): select cron.unschedule('yp-morning-digest'); drop function public.yp_morning_digest();
-- =====================================================================
