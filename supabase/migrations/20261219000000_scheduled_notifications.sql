-- =====================================================================
-- YP-MMS — notifikasi terjadwal: pengingat rapat, batas waktu mendekat, tugas terlambat, keputusan tanpa tindak lanjut (PRD 16.1, FR-014)
-- Prasyarat: notifikasi (20261124000000), tindak lanjut (20261202000000), penyapuan terjadwal (20261214000000, 20261215000000).
--
-- Sebelumnya pengingat dan batas waktu HANYA dihitung saat pengguna membuka aplikasi. Kini penjadwal (pg_cron, sama dengan penyapu
-- kedaluwarsa) menulisnya sebagai notifikasi tersimpan sekali per penerima dan objek, sehingga muncul di pusat notifikasi dan
-- dikirim real-time ke pengguna yang sedang terhubung. Model baca sudah menyembunyikan turunan yang sudah punya padanan tersimpan.
--
--   * pengingat    : rapat berstatus dijadwalkan yang mulai dalam 24 jam, ke peserta, pimpinan, dan notulis aktif.
--   * deadline     : tugas terbuka yang jatuh tempo dalam 3 hari, ke PIC.
--   * terlambat    : tugas terbuka yang lewat tenggat, ke PIC.
--   * tindak-lanjut-kosong : notulen disetujui lebih dari 2 hari dengan keputusan "memerlukan tindak lanjut" yang belum punya tindak
--                    lanjut sama sekali, ke pimpinan dan notulis rapat. Memantau aturan PRD §10 r6 tanpa menahan persetujuan (PD-1 terbuka).
-- Pesan tidak memuat judul rapat; kartu notifikasi mengambil judul lewat tautan hanya bagi yang berhak melihatnya.
-- =====================================================================

begin;

alter table public.notifications
  drop constraint notifications_kind_check,
  add constraint notifications_kind_check check (kind in ('undangan', 'pengingat', 'dibatalkan', 'notulen-review', 'notulen-revisi', 'notulen-disetujui',
    'tugas-baru', 'verifikasi', 'tugas-selesai', 'deadline', 'terlambat', 'tindak-lanjut-kosong'));

-- Satu pemberitahuan terjadwal per penerima dan objek (penjadwal berjalan berulang dan tidak boleh menggandakannya).
create unique index notifications_scheduled_once on public.notifications (recipient_id, kind, coalesce(meeting_id, action_id))
  where kind in ('pengingat', 'deadline', 'terlambat', 'tindak-lanjut-kosong');

do $pub$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications') then
    alter publication supabase_realtime add table public.notifications;
  end if;
end
$pub$;

create function public.notify_due()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer := 0;
  v_n     integer;
begin
  -- Pengingat rapat (24 jam ke depan).
  insert into public.notifications (recipient_id, kind, entity_type, meeting_id, message)
  select distinct r.uid, 'pengingat', 'meeting', m.id,
         'Rapat dimulai ' || to_char(m.starts_at at time zone 'Asia/Jakarta', 'DD-MM-YYYY HH24:MI') || ' WIB' || case when m.location is not null and m.location <> '' then ' · ' || m.location else '' end || '.'
    from public.meetings m
    cross join lateral (
      select mp.user_id as uid from public.meeting_participants mp where mp.meeting_id = m.id
      union select m.leader_id union select m.notetaker_id where m.notetaker_id is not null) r
    join public.profiles p on p.id = r.uid and p.is_active
   where m.deleted_at is null and m.status = 'dijadwalkan' and m.starts_at > now() and m.starts_at <= now() + interval '24 hours'
  on conflict do nothing;
  get diagnostics v_n = row_count;
  v_count := v_count + v_n;

  -- Batas waktu mendekat (3 hari) dan terlambat, untuk PIC tugas yang masih terbuka.
  insert into public.notifications (recipient_id, kind, entity_type, action_id, message)
  select a.pic_id, 'deadline', 'action', a.id,
         public.action_number(a.seq) || ' jatuh tempo ' || to_char(a.deadline_at at time zone 'Asia/Jakarta', 'DD-MM-YYYY HH24:MI') || ' WIB.'
    from public.action_items a join public.profiles p on p.id = a.pic_id and p.is_active
   where a.status in ('belum_dimulai', 'berjalan') and a.deadline_at > now() and a.deadline_at <= now() + interval '3 days'
  on conflict do nothing;
  get diagnostics v_n = row_count;
  v_count := v_count + v_n;

  insert into public.notifications (recipient_id, kind, entity_type, action_id, message)
  select a.pic_id, 'terlambat', 'action', a.id,
         public.action_number(a.seq) || ' melewati batas waktu ' || to_char(a.deadline_at at time zone 'Asia/Jakarta', 'DD-MM-YYYY HH24:MI') || ' WIB.'
    from public.action_items a join public.profiles p on p.id = a.pic_id and p.is_active
   where a.status in ('belum_dimulai', 'berjalan') and a.deadline_at <= now()
  on conflict do nothing;
  get diagnostics v_n = row_count;
  v_count := v_count + v_n;

  -- Keputusan yang memerlukan tindak lanjut tetapi belum punya satu pun (notulen disetujui > 2 hari).
  insert into public.notifications (recipient_id, kind, entity_type, meeting_id, message)
  select r.uid, 'tindak-lanjut-kosong', 'minute', x.meeting_id,
         x.n || ' keputusan memerlukan tindak lanjut tetapi belum memiliki tindak lanjut.'
    from (
      select mm.meeting_id, count(*) as n
        from public.meeting_minutes mm
        join public.meetings m on m.id = mm.meeting_id and m.deleted_at is null
        cross join lateral jsonb_array_elements(case when jsonb_typeof(mm.content -> 'decisions') = 'array' then mm.content -> 'decisions' else '[]'::jsonb end) d
       where mm.status = 'disetujui' and mm.approved_at <= now() - interval '2 days'
         and coalesce((d ->> 'needsAction')::boolean, true)
         and not exists (select 1 from public.action_items a where a.meeting_id = mm.meeting_id and a.decision_id = d ->> 'id')
       group by mm.meeting_id) x
    join public.meetings m on m.id = x.meeting_id
    cross join lateral (select m.leader_id as uid union select m.notetaker_id where m.notetaker_id is not null) r
    join public.profiles p on p.id = r.uid and p.is_active
  on conflict do nothing;
  get diagnostics v_n = row_count;
  v_count := v_count + v_n;

  return v_count;
end;
$$;

revoke all on function public.notify_due() from public, anon, authenticated;
grant execute on function public.notify_due() to service_role;

-- Penyapu terpusat kini juga menjalankan notifikasi terjadwal.
create or replace function public.yp_maintenance_sweep()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_access integer := public.temp_access_sweep();
  v_drafts integer := public.work_drafts_sweep();
  v_handoffs integer := 0;
  v_notified integer := public.notify_due();
  r record;
begin
  for r in select h.id, h.sender_id, h.meeting_id from public.draft_handoffs h where h.status = 'submitted' and h.expires_at <= now() for update skip locked loop
    update public.draft_handoffs set status = 'expired', payload = '{}'::jsonb, decided_at = now() where id = r.id;
    perform public.handoff_audit('Penyerahan draf berakhir', r.sender_id, r.meeting_id, 'Penyerahan draf kedaluwarsa tanpa keputusan');
    v_handoffs := v_handoffs + 1;
  end loop;

  return jsonb_build_object('temp_access_expired', v_access, 'drafts_expired', v_drafts, 'handoffs_expired', v_handoffs, 'notified', v_notified);
end;
$$;

commit;

-- =====================================================================
-- ROLLBACK MANUAL: jalankan ulang yp_maintenance_sweep dari 20261215000000; drop function public.notify_due(); drop index
--   notifications_scheduled_once; kembalikan notifications_kind_check tanpa 'deadline', 'terlambat', 'tindak-lanjut-kosong'
--   (hapus dulu barisnya); alter publication supabase_realtime drop table public.notifications.
-- =====================================================================
