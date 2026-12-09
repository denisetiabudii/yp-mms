-- =====================================================================
-- YP-MMS — aturan bisnis PRD yang sebelumnya menunggu keputusan (keputusan pemilik 2026-12-07)
-- Prasyarat: 20261222000000 (visibilitas tugas skalabel), 20261221000000 (visibilitas rapat skalabel).
--
-- 1. PRD §10 r6 "Setiap keputusan yang memerlukan aksi wajib memiliki minimal satu action item" — DITEGAKKAN saat persetujuan:
--    notulen tidak dapat berstatus "disetujui" selama ada keputusan bertanda "memerlukan tindak lanjut" tanpa satu pun tindak lanjut
--    yang tidak dibatalkan. Tindak lanjut sudah dapat dibuat dari keputusan sebelum persetujuan (pimpinan, notulis, pengelola),
--    jadi alur tidak macet; bila keputusan sebenarnya tidak memerlukan aksi, pimpinan meminta revisi agar penandanya diperbaiki.
--    Berlaku juga pada amandemen yang disetujui ulang. Dipasang sebagai pemicu sehingga tidak ada jalur yang terlewat.
-- 2. PRD §5 Super Admin: "Akses isi rapat tetap mengikuti kebijakan dan penugasan khusus." Super Admin tetap bukan pelaku alur kerja
--    (tidak dapat menjadi peserta, pimpinan, notulis, PIC, dan tidak dapat menulis apa pun di alur kerja), tetapi DAPAT MEMBACA rapat
--    yang secara eksplisit dibagikan kepadanya oleh pengelola rapat (meeting_access). Ia tidak dapat memberi akses kepada dirinya sendiri
--    karena hanya pengelola rapat yang dapat memberi akses; setiap pemberian dan pencabutan sudah diaudit.
-- 3. PRD §13 Audit Log "Admin/auditor berwenang": penugasan khusus "Auditor" (bukan role baru) yang diberikan Super Admin. Auditor
--    dapat membaca dan mengekspor Audit Log, hanya-baca, tanpa hak administrasi lain; role kerjanya tetap. Pemberian dan pencabutan diaudit.
-- =====================================================================

begin;

-- 1. Aturan §10 r6 pada saat persetujuan --------------------------------------------------------------------------------
create function public.minute_follow_up_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_missing integer;
begin
  if new.status = 'disetujui' and old.status is distinct from 'disetujui' then
    select count(*) into v_missing
      from jsonb_array_elements(case when jsonb_typeof(new.content -> 'decisions') = 'array' then new.content -> 'decisions' else '[]'::jsonb end) d
     where coalesce((d ->> 'needsAction')::boolean, false)
       and not exists (select 1 from public.action_items a
                        where a.meeting_id = new.meeting_id and a.decision_id = d ->> 'id' and a.status <> 'dibatalkan');

    if v_missing > 0 then
      raise exception '% keputusan yang memerlukan tindak lanjut belum memiliki tindak lanjut. Buat tindak lanjut (PIC dan batas waktu) untuk keputusan tersebut lebih dahulu lewat menu Keputusan, atau minta revisi bila keputusan itu tidak memerlukan tindak lanjut.', v_missing
        using errcode = '22023';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.minute_follow_up_guard() from public, anon, authenticated;

create trigger meeting_minutes_follow_up_guard
  before update of status on public.meeting_minutes
  for each row execute function public.minute_follow_up_guard();

-- 2. Super Admin: baca rapat yang dibagikan secara eksplisit -------------------------------------------------------------
-- Pemberian akses kepada Super Admin diizinkan (hanya pada meeting_access; peran alur kerja lain tetap ditolak).
drop trigger meeting_access_people_guard on public.meeting_access;

create function public.is_super_admin_reader()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_super_admin();
$$;

revoke all on function public.is_super_admin_reader() from public, anon;
grant execute on function public.is_super_admin_reader() to authenticated;

-- Pilihan "Beri akses" bagi pengelola rapat: Super Admin aktif (nama saja). Hanya untuk pengguna yang mengelola minimal satu rapat;
-- yang lain mendapat daftar kosong. Profil Super Admin tetap tidak terbaca langsung oleh pengguna alur kerja.
create function public.shareable_super_admins()
returns table (id uuid, full_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.full_name
    from public.profiles p
   where p.role = 'super_admin' and p.is_active
     and public.is_workflow_user()
     and exists (select 1 from public.meeting_managers mm where mm.user_id = (select auth.uid()))
   order by p.full_name;
$$;

revoke all on function public.shareable_super_admins() from public, anon;
grant execute on function public.shareable_super_admins() to authenticated;

create or replace function public.can_view_meeting(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select public.can_view_meeting_ctx(
             m, (select auth.uid()), public.is_workflow_user(), public.my_role()::text,
             public.my_unit_node_ids(), array(select public.my_org_scope()))
        or (m.deleted_at is null and public.is_super_admin()
            and exists (select 1 from public.meeting_access ma where ma.meeting_id = m.id and ma.user_id = (select auth.uid())))
      from public.meetings m
     where m.id = p_meeting
  ), false);
$$;

alter policy "meetings_select" on public.meetings
  using (public.can_view_meeting_ctx(meetings, (select auth.uid()), (select public.is_workflow_user()), (select public.my_role()::text),
                                     (select public.my_unit_node_ids()), (select array(select public.my_org_scope())))
         or (deleted_at is null and (select public.is_super_admin_reader())
             and exists (select 1 from public.meeting_access ma where ma.meeting_id = meetings.id and ma.user_id = (select auth.uid()))));

-- 3. Auditor (penugasan khusus) -----------------------------------------------------------------------------------------
create table public.audit_viewers (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  granted_by uuid references public.profiles (id) on delete set null,
  granted_at timestamptz not null default now()
);

alter table public.audit_viewers enable row level security;

create policy "audit_viewers_select" on public.audit_viewers
  for select to authenticated using ((user_id = (select auth.uid()) or (select public.is_super_admin())) and (select public.is_session_valid()));

revoke all on public.audit_viewers from anon, authenticated;
grant select on public.audit_viewers to authenticated;

create function public.is_auditor()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_session_valid() and exists (
    select 1 from public.audit_viewers v join public.profiles p on p.id = v.user_id
     where v.user_id = (select auth.uid()) and p.is_active);
$$;

revoke all on function public.is_auditor() from public, anon;
grant execute on function public.is_auditor() to authenticated;

create function public.admin_set_auditor(p_user uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select p.full_name into v_name from public.profiles p where p.id = p_user and p.role <> 'super_admin';

  if v_name is null then
    raise exception 'Pengguna tidak ditemukan atau sudah Super Admin.' using errcode = 'P0002';
  end if;

  if p_on then
    insert into public.audit_viewers (user_id, granted_by) values (p_user, (select auth.uid())) on conflict (user_id) do nothing;
  else
    delete from public.audit_viewers where user_id = p_user;
  end if;

  perform set_config('yp.audit_entity', p_user::text, true);
  perform public.write_audit(case when p_on then 'Beri akses auditor' else 'Cabut akses auditor' end, 'Pengguna', v_name,
    case when p_on then 'Penugasan Auditor (baca Audit Log) diberikan.' else 'Penugasan Auditor dicabut.' end);
end;
$$;

revoke all on function public.admin_set_auditor(uuid, boolean) from public, anon;
grant execute on function public.admin_set_auditor(uuid, boolean) to authenticated;

alter policy "audit_logs_select_admin" on public.audit_logs
  using ((select public.is_super_admin()) or (select public.is_auditor()));

-- Ekspor CSV juga terbuka bagi Auditor dan tetap dicatat lebih dahulu (tanpa catatan, tanpa ekspor).
create or replace function public.admin_log_audit_export(p_rows integer, p_filters text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (public.is_super_admin() or public.is_auditor()) then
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
-- ROLLBACK MANUAL: drop trigger meeting_minutes_follow_up_guard on public.meeting_minutes; drop function public.minute_follow_up_guard();
--   create trigger meeting_access_people_guard (lihat 20261206000000); jalankan ulang can_view_meeting dan kebijakan meetings_select dari
--   20261221000000; drop function public.is_super_admin_reader(), public.shareable_super_admins(); kebijakan audit_logs_select_admin kembali ke is_super_admin();
--   admin_log_audit_export kembali seperti 20261115000000; drop function public.admin_set_auditor(uuid, boolean), public.is_auditor();
--   drop table public.audit_viewers.
-- =====================================================================
