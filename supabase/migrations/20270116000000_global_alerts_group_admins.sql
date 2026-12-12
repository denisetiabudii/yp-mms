-- =====================================================================
-- Peringatan global hanya untuk Super Admin Grup (rancangan 3.3; sisa Tahap C). Sejak M60 yang berwenang atas pekerjaan ini hanyalah Super Admin Grup
-- (keputusan akses sementara, koordinasi rapat tanpa penanggung jawab utama), tetapi tiga pemberitahuan masih dikirim ke SEMUA akun super_admin aktif,
-- sehingga Super Admin Unit menerima peringatan yang tidak dapat ia tindaklanjuti. Kini dikirim lewat group_admin_ids() (super_admin tanpa cakupan).
--  * temp_access_notify: permintaan akses sementara yang menunggu keputusan.
--  * notify_primary_unavailable: penanggung jawab utama dinonaktifkan atau tidak lagi berperan pengelola.
--  * notify_idle_primaries: penanggung jawab utama tidak membuka aplikasi lebih dari batas hari.
-- Pemberitahuan yang sudah terkirim tidak diubah. Pemberitahuan kepada orang tertentu (pemohon, penerima undangan, penyetuju) tidak berubah.
-- =====================================================================

begin;

create or replace function public.temp_access_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform public.notify_request(
      public.group_admin_ids(),
      'Ada permintaan akses sementara yang menunggu keputusan Anda.');
  elsif new.status is distinct from old.status then
    if new.status = 'approved' then
      perform public.notify_request(array[new.requester_id],
        'Permintaan akses sementara Anda disetujui. Akses hanya baca sampai '
        || to_char(new.expires_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI') || ' WIB.');
    elsif new.status = 'rejected' then
      perform public.notify_request(array[new.requester_id], 'Permintaan akses sementara Anda ditolak.');
    elsif new.status = 'revoked' then
      perform public.notify_request(array[new.requester_id], 'Akses sementara Anda sudah dicabut.');
    end if;
  end if;

  return null;
end;
$$;

create or replace function public.notify_primary_unavailable(p_user uuid, p_reason text)
returns void
language sql
security definer
set search_path = ''
as $$
  with affected as (
    select coalesce(m.meeting_number, 'tanpa nomor') as number
      from public.meeting_managers mm
      join public.meetings m on m.id = mm.meeting_id
     where mm.user_id = p_user and mm.is_primary and m.deleted_at is null and m.status <> 'dibatalkan'
     order by m.starts_at desc
  ), summary as (
    select count(*) as n, (select string_agg(a.number, ', ') from (select number from affected limit 10) a) as numbers from affected
  )
  insert into public.notifications (recipient_id, kind, entity_type, message)
  select p.id, 'permintaan', 'akses',
         left('Penanggung jawab utama ' || (select x.full_name from public.profiles x where x.id = p_user) || ' ' || p_reason
              || '. ' || s.n || ' rapat perlu koordinasi agar aksesnya tidak hilang: ' || s.numbers
              || case when s.n > 10 then ', dan lainnya' else '' end || '.', 2000)
    from summary s
    join public.profiles p on p.id = any (public.group_admin_ids())
   where s.n > 0;
$$;

create or replace function public.notify_idle_primaries()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_count integer := 0;
begin
  for r in
    select distinct mm.user_id, p.full_name
      from public.meeting_managers mm
      join public.meetings m on m.id = mm.meeting_id and m.deleted_at is null and m.status in ('dijadwalkan', 'berlangsung')
      join public.profiles p on p.id = mm.user_id
      left join public.user_activity a on a.user_id = mm.user_id
     where mm.is_primary and a.idle_notified_at is null and public.user_is_idle(mm.user_id)
  loop
    insert into public.notifications (recipient_id, kind, entity_type, message)
    select sa.id, 'permintaan', 'akses',
           left('Penanggung jawab utama ' || r.full_name || ' tidak membuka aplikasi lebih dari ' || public.primary_idle_days()
                || ' hari. ' || (select count(*) from public.meeting_managers x join public.meetings m on m.id = x.meeting_id
                                  where x.user_id = r.user_id and x.is_primary and m.deleted_at is null and m.status in ('dijadwalkan', 'berlangsung'))
                || ' rapat perlu koordinasi.', 2000)
      from public.profiles sa
     where sa.id = any (public.group_admin_ids());

    insert into public.user_activity (user_id, last_seen_at, idle_notified_at)
    values (r.user_id, now() - make_interval(days => public.primary_idle_days() + 1), now())
    on conflict (user_id) do update set idle_notified_at = now();
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

commit;

-- =====================================================================
-- ROLLBACK (manual): jalankan ulang definisi fungsi dari 20261228000000 (temp_access_notify), 20261229000000 (notify_primary_unavailable), dan
--   20261231000000 (notify_idle_primaries) yang memakai profiles.role = 'super_admin' dan is_active.
-- =====================================================================
