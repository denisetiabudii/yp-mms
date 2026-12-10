-- =====================================================================
-- Keputusan pemilik 2026-12-10 (lanjutan 20261228000000):
--   * Membatalkan rapat hanya oleh penanggung jawab UTAMA. Editor dan penanggung jawab lain tidak. Bila rapat tidak punya
--     penanggung jawab utama yang layak, penanggung jawab lain (atau pengelola unit untuk non-Rahasia) boleh, agar tidak terkunci.
--   * Penanggung jawab utama dinonaktifkan atau tidak lagi berperan pengelola: Super Admin diberi tahu untuk berkoordinasi
--     (jumlah dan nomor rapat saja, tanpa judul). Rapat lama yang sudah begitu diberitahukan sekali oleh migrasi ini.
-- =====================================================================

begin;

create function public.can_cancel_meeting(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case
             when public.has_primary_manager(m.id, m.org_node_id)
               then public.can_manage_access(m.id)
                    and exists (select 1 from public.meeting_managers mm
                                 where mm.meeting_id = m.id and mm.user_id = (select auth.uid()) and mm.is_primary)
             else public.can_manage_meeting(m.id) and (public.can_manage_access(m.id) or not public.is_meeting_editor(m.id))
           end
      from public.meetings m
     where m.id = p_meeting
  ), false);
$$;
revoke all on function public.can_cancel_meeting(uuid) from public, anon;
grant execute on function public.can_cancel_meeting(uuid) to authenticated;

create or replace function public.meeting_cancel(p_meeting uuid, p_expected_version integer, p_reason text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m   public.meetings;
  v_new integer;
begin
  if v_uid is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;
  if not public.can_cancel_meeting(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then
    raise exception 'Alasan pembatalan wajib diisi (minimal 5 karakter).' using errcode = '22023';
  end if;

  select * into v_m from public.meetings where id = p_meeting for update;

  -- Wewenang diperiksa LAGI setelah baris terkunci: tanggung jawab dapat dicabut selagi permintaan ini menunggu.
  if not public.can_cancel_meeting(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  if v_m.status <> 'dijadwalkan' then
    raise exception 'Hanya rapat yang masih dijadwalkan yang dapat dibatalkan.' using errcode = '55000';
  end if;
  if p_expected_version is distinct from v_m.row_version then
    raise exception 'Data rapat sudah berubah oleh pengguna lain. Muat ulang lalu coba lagi.' using errcode = 'YP001';
  end if;

  update public.meetings
     set status = 'dibatalkan', cancelled_at = now(), cancel_reason = btrim(p_reason)
   where id = p_meeting
   returning row_version into v_new;

  perform public.write_audit(
    'Batalkan', 'Rapat', public.meeting_label(v_m.classification, v_m.title),
    'Rapat dibatalkan.', -- alasan tersimpan di rapat, tidak di audit
    jsonb_build_array(jsonb_build_object('field', 'Status', 'before', v_m.status::text, 'after', 'dibatalkan'))
  );

  perform public.notify_meeting(p_meeting, (select array_agg(mp.user_id) from public.meeting_participants mp where mp.meeting_id = p_meeting),
    'dibatalkan', 'Rapat "' || v_m.title || '" dibatalkan. Alasan: ' || btrim(p_reason));

  return v_new;
end;
$$;

-- Semua Super Admin aktif, termasuk yang melakukan perubahan: ini daftar pekerjaan koordinasi, bukan pemberitahuan biasa.
create function public.notify_primary_unavailable(p_user uuid, p_reason text)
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
    join public.profiles p on p.role = 'super_admin' and p.is_active
   where s.n > 0;
$$;

create function public.profiles_primary_unavailable()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.is_active and not new.is_active then
    perform public.notify_primary_unavailable(new.id, 'dinonaktifkan');
  elsif new.is_active and old.role in ('direktur_unit', 'manager', 'kepala_divisi')
        and new.role not in ('direktur_unit', 'manager', 'kepala_divisi') then
    perform public.notify_primary_unavailable(new.id, 'tidak lagi berperan pengelola');
  end if;

  return null;
end;
$$;
create trigger profiles_primary_unavailable after update of is_active, role on public.profiles
  for each row execute function public.profiles_primary_unavailable();

revoke all on function public.notify_primary_unavailable(uuid, text), public.profiles_primary_unavailable() from public, anon, authenticated;

-- Rapat lama yang penanggung jawab utamanya sudah tidak tersedia.
select public.notify_primary_unavailable(p.id, case when p.is_active then 'tidak lagi berperan pengelola' else 'dinonaktifkan' end)
  from public.profiles p
 where (not p.is_active or p.role not in ('direktur_unit', 'manager', 'kepala_divisi'))
   and exists (select 1 from public.meeting_managers mm where mm.user_id = p.id and mm.is_primary);

commit;

-- =====================================================================
-- ROLLBACK (manual): jalankan ulang meeting_cancel sebelumnya, lalu drop trigger profiles_primary_unavailable dan fungsi
-- can_cancel_meeting, notify_primary_unavailable, profiles_primary_unavailable.
-- =====================================================================
