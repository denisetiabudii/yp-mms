-- Siapa yang boleh menulis notulen (2026-12-17, keputusan pemilik; tahap 2B aturan klasifikasi).
--   * Notulis yang ditunjuk, selama belum tercatat "Izin", "Sakit", atau "Tidak hadir".
--   * Rapat Umum: juga setiap peserta berjabatan Notulis yang tercatat "Hadir", "Online", atau "Terlambat".
--   * Rapat Internal dan Rahasia: hanya notulis yang ditunjuk. Notulis yang tidak hadir diganti lewat meeting_set_notetaker.
--   * Rapat Rahasia: pimpinan yang tercatat tidak hadir diganti (meeting_replace_absent_leader) sebelum notulen disetujui.
--
-- Fungsi yang diganti disalin dari definisi terbarunya; hanya syarat wewenang yang diubah.
-- Prasyarat: 20270218000000.

create or replace function public.attendance_absent(p_meeting uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.meeting_participants mp
                  where mp.meeting_id = p_meeting and mp.user_id = p_user and mp.attendance_status in ('Izin', 'Sakit', 'Tidak hadir'));
$$;

revoke all on function public.attendance_absent(uuid, uuid) from public, anon, authenticated;

create or replace function public.can_write_minute(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select public.can_view_meeting(m.id)
       and not public.attendance_absent(m.id, (select auth.uid()))
       and (
         coalesce(m.notetaker_id = (select auth.uid()), false)
         or (m.classification = 'umum'
             and exists (select 1 from public.meeting_participants mp
                          where mp.meeting_id = m.id and mp.user_id = (select auth.uid()) and mp.attendance_status in ('Hadir', 'Online', 'Terlambat'))
             and exists (select 1 from public.user_assignments a join public.positions p on p.id = a.position_id
                          where a.user_id = (select auth.uid()) and lower(btrim(p.name)) = 'notulis'))
       )
      from public.meetings m
     where m.id = p_meeting
  ), false);
$$;

revoke all on function public.can_write_minute(uuid) from public, anon;
grant execute on function public.can_write_minute(uuid) to authenticated;

create or replace function public.minute_save_draft(p_meeting uuid, p_expected_version integer, p_content jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := (select auth.uid());
  v_m       public.meetings;
  v_old     public.meeting_minutes;
  v_exists  boolean;
  v_content jsonb;
  v_new     integer;
begin
  if v_uid is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;

  -- Mengunci rapat menyerialkan penyimpanan pertama yang bersamaan dan pergantian notulis.
  select * into v_m from public.meetings where id = p_meeting for update;

  if v_m.status = 'dibatalkan' then
    raise exception 'Rapat ini sudah dibatalkan.' using errcode = '55000';
  end if;
  if not public.can_write_minute(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select * into v_old from public.meeting_minutes where meeting_id = p_meeting;
  v_exists := found;

  if v_exists and v_old.status not in ('draft', 'revisi', 'ditolak') then
    raise exception 'Notulen sudah diajukan atau disetujui dan tidak dapat diubah.' using errcode = '55000';
  end if;
  if p_expected_version is distinct from (case when v_exists then v_old.row_version else 0 end) then
    raise exception 'Notulen sudah berubah. Muat ulang lalu coba lagi.' using errcode = 'YP001';
  end if;

  v_content := public.minute_clean_content(p_meeting, p_content);

  if v_exists then
    update public.meeting_minutes
       set content = v_content, row_version = row_version + 1, updated_by = v_uid, updated_at = now()
     where meeting_id = p_meeting
     returning row_version into v_new;
  else
    insert into public.meeting_minutes (meeting_id, content, created_by, updated_by)
    values (p_meeting, v_content, v_uid, v_uid)
    returning row_version into v_new;

    insert into public.minute_events (meeting_id, actor_id, action) values (p_meeting, v_uid, 'Notulen dibuat');
  end if;

  perform public.write_audit(
    case when v_exists then 'Ubah' else 'Buat' end, 'Notulen', public.meeting_label(v_m.classification, v_m.title),
    case when v_exists then 'Draf notulen diperbarui.' else 'Draf notulen dibuat.' end,
    jsonb_build_array(jsonb_build_object('field', 'ID rapat', 'before', null, 'after', p_meeting::text))
  );

  return v_new;
end;
$$;

create or replace function public.minute_submit(p_meeting uuid, p_expected_version integer, p_content jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := (select auth.uid());
  v_m        public.meetings;
  v_old      public.meeting_minutes;
  v_exists   boolean;
  v_content  jsonb;
  v_version  integer;
  v_previous text;
begin
  if v_uid is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;

  select * into v_m from public.meetings where id = p_meeting for update;

  if v_m.status = 'dibatalkan' then
    raise exception 'Rapat ini sudah dibatalkan.' using errcode = '55000';
  end if;
  if not public.can_write_minute(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select * into v_old from public.meeting_minutes where meeting_id = p_meeting;
  v_exists := found;

  if v_exists and v_old.status not in ('draft', 'revisi', 'ditolak') then
    raise exception 'Notulen sudah diajukan atau disetujui dan tidak dapat diubah.' using errcode = '55000';
  end if;
  if p_expected_version is distinct from (case when v_exists then v_old.row_version else 0 end) then
    raise exception 'Notulen sudah berubah. Muat ulang lalu coba lagi.' using errcode = 'YP001';
  end if;

  v_content := public.minute_clean_content(p_meeting, p_content);

  -- Kelengkapan (sama dengan editor): setiap agenda punya pembahasan, ada kesimpulan, keputusan tidak kosong.
  if exists (
       select 1 from public.meeting_agendas a
        where a.meeting_id = p_meeting
          and not exists (select 1 from jsonb_array_elements(v_content -> 'agendaNotes') n
                           where (n ->> 'agendaOrder')::integer = a.position and btrim(n ->> 'discussion') <> '')
     ) then
    raise exception 'Ringkasan pembahasan setiap agenda wajib diisi.' using errcode = '22023';
  end if;
  if btrim(v_content ->> 'conclusion') = '' then
    raise exception 'Kesimpulan rapat wajib diisi.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(v_content -> 'decisions') d where btrim(d ->> 'text') = '') then
    raise exception 'Rumusan keputusan tidak boleh kosong. Isi atau hapus barisnya.' using errcode = '22023';
  end if;

  select coalesce(max(v.version), 0) + 1 into v_version from public.minute_versions v where v.meeting_id = p_meeting;
  v_previous := case when not v_exists then 'Belum dibuat'
                     else case v_old.status::text when 'draft' then 'Draf' when 'revisi' then 'Revisi' else 'Ditolak' end end;

  if v_exists then
    update public.meeting_minutes
       set content = v_content, status = 'menunggu_review', row_version = row_version + 1, updated_by = v_uid, updated_at = now()
     where meeting_id = p_meeting;
  else
    insert into public.meeting_minutes (meeting_id, status, content, created_by, updated_by)
    values (p_meeting, 'menunggu_review', v_content, v_uid, v_uid);
    insert into public.minute_events (meeting_id, actor_id, action) values (p_meeting, v_uid, 'Notulen dibuat');
  end if;

  insert into public.minute_versions (meeting_id, version, saved_by, reason, content)
  values (p_meeting, v_version, v_uid,
          case when v_previous in ('Revisi', 'Ditolak') then 'Perbaikan setelah tinjauan'
               when v_version > 1 then 'Amandemen diajukan ulang'
               else 'Diajukan untuk tinjauan' end,
          v_content);

  insert into public.minute_events (meeting_id, actor_id, action, note)
  values (p_meeting, v_uid, 'Diajukan untuk tinjauan', 'Versi ' || v_version);

  perform public.write_audit(
    'Ajukan', 'Notulen', public.meeting_label(v_m.classification, v_m.title),
    'Notulen versi ' || v_version || ' diajukan untuk tinjauan.',
    jsonb_build_array(
      jsonb_build_object('field', 'Status', 'before', v_previous, 'after', 'Menunggu Tinjauan'),
      jsonb_build_object('field', 'ID rapat', 'before', null, 'after', p_meeting::text))
  );

  perform public.notify_minute(p_meeting, array[v_m.leader_id], 'notulen-review',
    'Notulen "' || v_m.title || '" (versi ' || v_version || ') menunggu tinjauan Anda.');

  return v_version;
end;
$$;

create or replace function public.minute_amend(p_meeting uuid, p_expected_version integer, p_reason text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_m      public.meetings;
  v_old    public.meeting_minutes;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_new    integer;
begin
  if v_uid is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;

  select * into v_m from public.meetings where id = p_meeting for update;
  select * into v_old from public.meeting_minutes where meeting_id = p_meeting;

  if v_old.status is distinct from 'disetujui' then
    raise exception 'Hanya notulen yang sudah disetujui yang dapat diamandemen.' using errcode = '55000';
  end if;
  if (v_m.leader_id is distinct from v_uid and not public.can_write_minute(p_meeting)) or not public.can_view_meeting(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if p_expected_version is distinct from v_old.row_version then
    raise exception 'Notulen sudah berubah. Muat ulang lalu coba lagi.' using errcode = 'YP001';
  end if;
  if v_reason = '' or char_length(v_reason) > 2000 then
    raise exception 'Alasan amandemen wajib diisi.' using errcode = '22023';
  end if;

  update public.meeting_minutes
     set status = 'draft', approved_by = null, approved_at = null, row_version = row_version + 1, updated_by = v_uid, updated_at = now()
   where meeting_id = p_meeting
   returning row_version into v_new;

  insert into public.minute_events (meeting_id, actor_id, action, note) values (p_meeting, v_uid, 'Amandemen dimulai', v_reason);

  perform public.write_audit(
    'Ubah', 'Notulen', public.meeting_label(v_m.classification, v_m.title),
    'Amandemen notulen dimulai.' || case when v_m.classification = 'rahasia' then '' else ' Alasan: ' || v_reason end,
    jsonb_build_array(
      jsonb_build_object('field', 'Status', 'before', 'Disetujui', 'after', 'Draf'),
      jsonb_build_object('field', 'ID rapat', 'before', null, 'after', p_meeting::text))
  );

  perform public.notify_minute(p_meeting, array[v_m.notetaker_id, v_m.leader_id], 'notulen-revisi',
    'Amandemen notulen "' || v_m.title || '" dimulai: ' || v_reason);

  return v_new;
end;
$$;

create or replace function public.minute_review(p_meeting uuid, p_expected_version integer, p_decision text, p_note text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := (select auth.uid());
  v_m        public.meetings;
  v_old      public.meeting_minutes;
  v_note     text := btrim(coalesce(p_note, ''));
  v_status   public.minute_status;
  v_after    text;
  v_awaiting integer := 0;
  v_secret   boolean;
begin
  if v_uid is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;

  select * into v_m from public.meetings where id = p_meeting for update;
  select * into v_old from public.meeting_minutes where meeting_id = p_meeting;

  -- Hanya pimpinan rapat, hanya notulen yang menunggu tinjauan.
  if v_m.leader_id is distinct from v_uid or not public.can_view_meeting(p_meeting)
     or v_old.status is distinct from 'menunggu_review' then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if p_expected_version is distinct from v_old.row_version then
    raise exception 'Notulen sudah berubah. Muat ulang lalu coba lagi.' using errcode = 'YP001';
  end if;
  if p_decision is null or p_decision not in ('approve', 'revise', 'reject') then
    raise exception 'Keputusan tinjauan tidak dikenal.' using errcode = '22023';
  end if;
  if p_decision <> 'approve' and v_note = '' then
    raise exception '%', case when p_decision = 'revise' then 'Komentar wajib diisi saat meminta revisi.' else 'Alasan penolakan wajib diisi.' end using errcode = '22023';
  end if;
  if char_length(v_note) > 2000 then
    raise exception 'Komentar maksimal 2000 karakter.' using errcode = '22023';
  end if;

  v_secret := v_m.classification = 'rahasia';

  -- Rapat Rahasia: pimpinan yang tercatat tidak hadir diganti dulu sebelum notulen disetujui.
  if v_secret and p_decision = 'approve' and public.attendance_absent(p_meeting, v_uid) then
    raise exception 'Pimpinan tercatat tidak hadir. Ganti pimpinan rapat sebelum notulen disetujui.' using errcode = '55000';
  end if;
  v_status := case p_decision when 'approve' then 'disetujui' when 'revise' then 'revisi' else 'ditolak' end::public.minute_status;
  v_after  := case p_decision when 'approve' then 'Disetujui' when 'revise' then 'Revisi' else 'Ditolak' end;

  if p_decision = 'approve' then
    v_awaiting := public.minute_awaiting_follow_up(p_meeting);
  end if;

  update public.meeting_minutes
     set status = v_status,
         approved_by = case when p_decision = 'approve' then v_uid end,
         approved_at = case when p_decision = 'approve' then now() end,
         row_version = row_version + 1, updated_by = v_uid, updated_at = now()
   where meeting_id = p_meeting;

  insert into public.minute_events (meeting_id, actor_id, action, note)
  values (p_meeting, v_uid,
          case p_decision when 'approve' then 'Disetujui' when 'revise' then 'Revisi diminta' else 'Ditolak' end,
          nullif(v_note, ''));

  perform public.write_audit(
    case when p_decision = 'approve' then 'Setujui' else 'Minta revisi' end, 'Notulen', public.meeting_label(v_m.classification, v_m.title),
    case p_decision
      when 'approve' then 'Notulen disetujui.' || case when v_awaiting > 0 then ' ' || v_awaiting || ' keputusan memerlukan tindak lanjut dan belum memilikinya.' else '' end
      when 'revise' then 'Revisi diminta.' || case when v_secret then '' else ' ' || v_note end
      else 'Notulen ditolak.' || case when v_secret then '' else ' ' || v_note end
    end,
    jsonb_build_array(
      jsonb_build_object('field', 'Status', 'before', 'Menunggu Tinjauan', 'after', v_after),
      jsonb_build_object('field', 'ID rapat', 'before', null, 'after', p_meeting::text))
  );

  if p_decision = 'approve' then
    perform public.notify_minute(p_meeting,
      array(select v_m.notetaker_id union select p.user_id from public.meeting_participants p where p.meeting_id = p_meeting),
      'notulen-disetujui', 'Notulen "' || v_m.title || '" telah disetujui.');
  else
    -- Pada rapat Umum yang mengajukan bisa notulis selain yang ditunjuk.
    perform public.notify_minute(p_meeting, array(select v_m.notetaker_id union select v_old.updated_by), 'notulen-revisi',
      'Notulen "' || v_m.title || '" ' || case when p_decision = 'revise' then 'perlu direvisi' else 'ditolak' end || ': ' || v_note);
  end if;

  return v_awaiting;
end;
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
      select public.can_write_minute(m.id)
             and m.deleted_at is null and m.status <> 'dibatalkan'
             and not exists (select 1 from public.meeting_minutes mm where mm.meeting_id = m.id and mm.status in ('menunggu_review', 'disetujui'))
        from public.meetings m where m.id = p_target and public.is_workflow_user()), false)
    when 'action' then coalesce((
      select (a.pic_id = (select auth.uid()) or public.can_manage_action(a.id))
             and a.status not in ('selesai', 'dibatalkan')
        from public.action_items a where a.id = p_target and public.is_workflow_user()), false)
    else false end;
$$;

create or replace function public.meeting_replace_absent_leader(p_meeting uuid, p_expected_version integer, p_leader uuid)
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

  if not public.can_manage_meeting(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if v_m.status = 'dibatalkan' then
    raise exception 'Rapat ini sudah dibatalkan.' using errcode = '55000';
  end if;
  if p_expected_version is distinct from v_m.row_version then
    raise exception 'Data rapat sudah berubah oleh pengguna lain. Muat ulang lalu coba lagi.' using errcode = 'YP001';
  end if;
  if v_m.classification <> 'rahasia' or v_m.leader_id is null or not public.attendance_absent(p_meeting, v_m.leader_id) then
    raise exception 'Penggantian ini hanya untuk rapat Rahasia yang pimpinannya tercatat tidak hadir.' using errcode = '55000';
  end if;
  if exists (select 1 from public.meeting_minutes mm where mm.meeting_id = p_meeting and mm.status = 'disetujui') then
    raise exception 'Notulen sudah disetujui.' using errcode = '55000';
  end if;

  perform public.meeting_assert_active(p_leader, 'Pimpinan rapat');

  if not exists (select 1 from public.meeting_participants mp
                  where mp.meeting_id = p_meeting and mp.user_id = p_leader and mp.attendance_status in ('Hadir', 'Online', 'Terlambat')) then
    raise exception 'Pimpinan pengganti harus peserta yang tercatat hadir.' using errcode = '22023';
  end if;

  update public.meetings set leader_id = p_leader where id = p_meeting returning row_version into v_new;

  perform public.write_audit(
    'Ubah', 'Rapat', public.meeting_label(v_m.classification, v_m.title), 'Pimpinan rapat yang tidak hadir diganti.',
    jsonb_build_array(jsonb_build_object('field', 'ID rapat', 'before', null, 'after', p_meeting::text))
  );
  perform public.notify_meeting(p_meeting, array[p_leader], 'undangan', 'Anda ditetapkan sebagai pimpinan rapat "' || v_m.title || '".');

  return v_new;
end;
$$;

revoke all on function public.meeting_replace_absent_leader(uuid, integer, uuid) from public, anon;
grant execute on function public.meeting_replace_absent_leader(uuid, integer, uuid) to authenticated;

-- ROLLBACK (manual): jalankan ulang minute_save_draft, minute_submit, minute_amend, minute_review (20261201000000) dan attachment_can_add
-- (20270102000000); hapus can_write_minute, attendance_absent, meeting_replace_absent_leader.
