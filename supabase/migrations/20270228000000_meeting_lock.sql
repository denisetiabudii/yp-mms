-- Rapat TERKUNCI (2026-12-19, keputusan pemilik): rapat yang sudah final tidak dapat diubah apa pun oleh siapa pun di aplikasi, termasuk penanggung jawab utama.
--   * Dikunci manual oleh penanggung jawab utama (meeting_lock), hanya setelah rapat selesai dengan notulen disetujui, atau rapat dibatalkan.
--   * Kunci otomatis (opsional, bawaan MATI): pengaturan app_settings 'meeting_auto_lock_days' = jumlah hari setelah notulen disetujui.
--   * Terkunci artinya: data rapat, peserta dan kehadiran, agenda, penanggung jawab, izin akses, notulen beserta versinya, lampiran, dan catatan rapat
--     ditolak di tingkat tabel (pemicu), jadi tidak ada fungsi atau jalur lain yang dapat melewatinya. Tindak lanjut (action_items) tidak ikut terkunci:
--     pekerjaannya berjalan terus. Membaca tidak terpengaruh.
--   * Tidak ada tombol buka kunci di aplikasi. Pembukaan darurat hanya lewat perubahan database yang disetujui pemilik (lihat docs/RENCANA_TANGGAP_INSIDEN.md).
-- Prasyarat: 20270227000000.

alter table public.meetings
  add column if not exists locked_at timestamptz,
  add column if not exists locked_by uuid references public.profiles (id) on delete set null;

create or replace function public.meeting_locked(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select m.locked_at is not null
        or exists (
             select 1
               from public.app_settings s, public.meeting_minutes mm
              where s.key = 'meeting_auto_lock_days' and jsonb_typeof(s.value) = 'number' and (s.value #>> '{}')::numeric > 0
                and mm.meeting_id = m.id and mm.status = 'disetujui' and mm.approved_at is not null
                and mm.approved_at < now() - ((s.value #>> '{}')::numeric * interval '1 day'))
      from public.meetings m
     where m.id = p_meeting
  ), false);
$$;

revoke all on function public.meeting_locked(uuid) from public, anon, authenticated;

-- Pemicu: tabel anak yang memuat meeting_id.
create or replace function public.meeting_lock_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := nullif((case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end) ->> 'meeting_id', '')::uuid;
begin
  if v_id is not null and public.meeting_locked(v_id) then
    raise exception 'Rapat ini terkunci. Tidak ada yang dapat mengubahnya, termasuk penanggung jawab utama.' using errcode = '55000';
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- Pemicu: tabel rapat itu sendiri. Hanya row_version dan updated_at yang boleh bergerak pada rapat terkunci.
create or replace function public.meetings_lock_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if public.meeting_locked(old.id) then
      raise exception 'Rapat ini terkunci. Tidak ada yang dapat mengubahnya, termasuk penanggung jawab utama.' using errcode = '55000';
    end if;

    return old;
  end if;

  if public.meeting_locked(old.id) and (to_jsonb(new) - array['row_version', 'updated_at']) is distinct from (to_jsonb(old) - array['row_version', 'updated_at']) then
    raise exception 'Rapat ini terkunci. Tidak ada yang dapat mengubahnya, termasuk penanggung jawab utama.' using errcode = '55000';
  end if;

  return new;
end;
$$;

revoke all on function public.meeting_lock_guard(), public.meetings_lock_guard() from public, anon, authenticated;

create or replace trigger meetings_lock_guard before update or delete on public.meetings for each row execute function public.meetings_lock_guard();
create or replace trigger meeting_participants_lock_guard before insert or update or delete on public.meeting_participants for each row execute function public.meeting_lock_guard();
create or replace trigger meeting_agendas_lock_guard before insert or update or delete on public.meeting_agendas for each row execute function public.meeting_lock_guard();
create or replace trigger meeting_access_lock_guard before insert or update or delete on public.meeting_access for each row execute function public.meeting_lock_guard();
create or replace trigger meeting_managers_lock_guard before insert or update or delete on public.meeting_managers for each row execute function public.meeting_lock_guard();
create or replace trigger meeting_minutes_lock_guard before insert or update or delete on public.meeting_minutes for each row execute function public.meeting_lock_guard();
create or replace trigger minute_versions_lock_guard before insert or update or delete on public.minute_versions for each row execute function public.meeting_lock_guard();
create or replace trigger minute_events_lock_guard before insert or update or delete on public.minute_events for each row execute function public.meeting_lock_guard();
create or replace trigger attachments_lock_guard before insert or update or delete on public.attachments for each row execute function public.meeting_lock_guard();
create or replace trigger action_notes_lock_guard before insert or update or delete on public.action_notes for each row execute function public.meeting_lock_guard();
create or replace trigger meeting_change_history_lock_guard before insert or update or delete on public.meeting_change_history for each row execute function public.meeting_lock_guard();

-- Mengunci: hanya penanggung jawab utama, setelah rapat final.
create or replace function public.meeting_lock(p_meeting uuid, p_expected_version integer)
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

  select * into v_m from public.meetings where id = p_meeting for update;

  if not public.is_primary_manager(p_meeting) then
    raise exception 'Hanya penanggung jawab utama yang dapat mengunci rapat.' using errcode = '42501';
  end if;
  if public.meeting_locked(p_meeting) then
    raise exception 'Rapat ini sudah terkunci.' using errcode = '55000';
  end if;
  if p_expected_version is distinct from v_m.row_version then
    raise exception 'Data rapat sudah berubah oleh pengguna lain. Muat ulang lalu coba lagi.' using errcode = 'YP001';
  end if;
  if v_m.status not in ('selesai', 'dibatalkan') then
    raise exception 'Rapat hanya dapat dikunci setelah selesai atau dibatalkan.' using errcode = '55000';
  end if;
  if v_m.status = 'selesai' and not exists (select 1 from public.meeting_minutes mm where mm.meeting_id = p_meeting and mm.status = 'disetujui') then
    raise exception 'Rapat yang selesai hanya dapat dikunci setelah notulennya disetujui.' using errcode = '55000';
  end if;

  update public.meetings set locked_at = now(), locked_by = v_uid where id = p_meeting returning row_version into v_new;

  perform public.write_audit(
    'Kunci', 'Rapat', public.meeting_label(v_m.classification, v_m.title), 'Rapat dikunci. Tidak ada yang dapat mengubahnya lagi.',
    jsonb_build_array(jsonb_build_object('field', 'ID rapat', 'before', null, 'after', p_meeting::text))
  );

  return v_new;
end;
$$;

-- Keadaan kunci untuk layar (hanya untuk yang boleh melihat rapat).
create or replace function public.meeting_lock_info(p_meeting uuid)
returns table (locked boolean, locked_at timestamptz, locked_by_name text, auto_locked boolean, lockable boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select public.meeting_locked(m.id),
         m.locked_at,
         (select p.full_name from public.profiles p where p.id = m.locked_by),
         m.locked_at is null and public.meeting_locked(m.id),
         not public.meeting_locked(m.id) and public.is_primary_manager(m.id)
           and (m.status = 'dibatalkan' or (m.status = 'selesai' and exists (select 1 from public.meeting_minutes mm where mm.meeting_id = m.id and mm.status = 'disetujui')))
    from public.meetings m
   where m.id = p_meeting and public.can_view_meeting(m.id);
$$;

-- Peran pengguna pada tiap rapat (yang tertinggi), untuk mengelompokkan daftar di halaman manajemen peserta.
create or replace function public.my_meeting_roles(p_ids uuid[])
returns table (meeting_id uuid, role text)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id,
         case when public.is_primary_manager(m.id) then 'utama'
              when public.can_manage_access(m.id) then 'pj'
              when m.moderator_id = (select auth.uid()) then 'moderator'
              when public.can_manage_meeting(m.id) then 'pengelola'
              when m.notetaker_id = (select auth.uid()) then 'notulis'
              when m.leader_id = (select auth.uid()) then 'pimpinan'
              else 'peserta' end
    from public.meetings m
   where m.id = any (p_ids) and m.deleted_at is null and public.can_view_meeting(m.id);
$$;

revoke all on function public.meeting_lock(uuid, integer), public.meeting_lock_info(uuid), public.my_meeting_roles(uuid[]) from public, anon;
grant execute on function public.meeting_lock(uuid, integer), public.meeting_lock_info(uuid), public.my_meeting_roles(uuid[]) to authenticated;

create or replace function public.can_manage_attendance_of(p_meeting uuid, p_target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select public.can_view_meeting(m.id) and not public.meeting_locked(m.id)
       and (public.is_primary_manager(m.id)
            or (public.can_set_attendance(m.id)
                and (select auth.uid()) is distinct from p_target
                and m.moderator_id is distinct from p_target
                and not exists (select 1 from public.meeting_managers mm where mm.meeting_id = m.id and mm.user_id = p_target)))
      from public.meetings m
     where m.id = p_meeting
  ), false);
$$;

create or replace function public.can_write_minute(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select public.can_view_meeting(m.id) and not public.meeting_locked(m.id)
       and public.attendance_confirmed(m.id, (select auth.uid()))
       and (
         coalesce(m.notetaker_id = (select auth.uid()), false)
         or (m.classification = 'umum'
             and exists (select 1 from public.user_assignments a join public.positions p on p.id = a.position_id
                          where a.user_id = (select auth.uid()) and lower(btrim(p.name)) = 'notulis'))
       )
      from public.meetings m
     where m.id = p_meeting
  ), false);
$$;

create or replace function public.attachment_can_add(p_kind text, p_target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_kind
    when 'meeting' then coalesce((
      select (public.can_write_minute(m.id)
              -- Bahan rapat diunggah notulis sebelum kehadiran diisi.
              or (m.notetaker_id = (select auth.uid()) and not public.attendance_absent(m.id, m.notetaker_id)))
             and m.deleted_at is null and m.status <> 'dibatalkan' and not public.meeting_locked(m.id)
             and not exists (select 1 from public.meeting_minutes mm where mm.meeting_id = m.id and mm.status in ('menunggu_review', 'disetujui'))
        from public.meetings m where m.id = p_target and public.is_workflow_user()), false)
    when 'action' then coalesce((
      select (a.pic_id = (select auth.uid()) or public.can_manage_action(a.id))
             and a.status not in ('selesai', 'dibatalkan')
        from public.action_items a where a.id = p_target and public.is_workflow_user()), false)
    else false end;
$$;

-- ROLLBACK (manual): hapus semua pemicu *_lock_guard, fungsi meeting_lock, meeting_lock_info, meeting_locked, meeting_lock_guard, meetings_lock_guard;
-- jalankan ulang can_manage_attendance_of (20270227000000), can_write_minute (20270224000000), attachment_can_add (20270221000000); hapus kolom locked_at dan locked_by.
-- BUKA KUNCI DARURAT (hanya lewat perubahan database yang disetujui pemilik, dicatat di Audit Log):
--   alter table public.meetings disable trigger meetings_lock_guard;
--   update public.meetings set locked_at = null, locked_by = null where id = '<id rapat>';
--   alter table public.meetings enable trigger meetings_lock_guard;
--   select public.write_audit('Buka kunci', 'Rapat', '<label>', 'Kunci rapat dibuka darurat atas persetujuan pemilik.');
