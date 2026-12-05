-- =====================================================================
-- YP-MMS — modul notulen: pengajuan, tinjauan, persetujuan, amandemen, dan versi (FR-007, FR-011)
-- Prasyarat: draf notulen (20261125000000), notifikasi (20261124000000), rapat sampai 20261130000000.
--
-- Acuan perilaku: Mode Demo (submitMinute, reviewMinute, startMinuteAmendment, canEditMinute, canReviewMinute).
--   * Hanya notulis yang SEDANG ditugaskan yang mengajukan (status draf, revisi, atau ditolak; rapat tidak dibatalkan).
--     Setiap pengajuan membuat versi baru yang tidak dapat diubah.
--   * Hanya pimpinan rapat yang menyetujui, meminta revisi, atau menolak (revisi dan tolak wajib berkomentar).
--     Satu langkah persetujuan: rantai persetujuan (PRD 20.2 no.2) belum diputuskan.
--   * Persetujuan TIDAK ditahan oleh keputusan tanpa tindak lanjut (PD-1); jumlahnya hanya dilaporkan.
--   * Notulen disetujui hanya-baca; perubahan lewat amandemen (notulis atau pimpinan, alasan wajib), versi tetap.
--   * Audit rapat Rahasia tanpa judul, isi, komentar, atau alasan.
-- =====================================================================

begin;

do $guard$
begin
  if to_regprocedure('public.minute_save_draft(uuid, integer, jsonb)') is null
     or to_regclass('public.notifications') is null then
    raise exception 'Draf notulen atau notifikasi belum ada; terapkan migrasi sebelumnya lebih dahulu.';
  end if;
end
$guard$;

alter table public.meeting_minutes
  add column approved_by uuid,
  add column approved_at timestamptz;

create table public.minute_versions (
  meeting_id uuid not null references public.meeting_minutes (meeting_id) on delete cascade,
  version    integer not null check (version >= 1),
  saved_at   timestamptz not null default now(),
  saved_by   uuid not null,
  reason     text not null check (char_length(reason) between 1 and 200),
  content    jsonb not null check (jsonb_typeof(content) = 'object'),
  primary key (meeting_id, version)
);

create trigger minute_versions_no_change
  before update on public.minute_versions
  for each row execute function public.minute_events_immutable();

alter table public.minute_versions enable row level security;

create policy "minute_versions_select" on public.minute_versions
  for select to authenticated using ((select public.can_view_meeting(meeting_id)));

revoke all on public.minute_versions from anon, authenticated;
grant select on public.minute_versions to authenticated;
-- Penulisan hanya lewat fungsi di bawah (sama dengan tabel otoritas rapat).
revoke insert, update, delete, truncate on public.meeting_minutes, public.minute_events, public.minute_versions from service_role;

-- Validasi dan perapian isi notulen (sama dengan yang dipakai penyimpanan draf sejak 20261125000000).
create function public.minute_clean_content(p_meeting uuid, p_content jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_item      jsonb;
  v_order     integer;
  v_id        text;
  v_owner     text;
  v_orders    integer[] := '{}';
  v_ids       text[] := '{}';
  v_notes     jsonb := '[]'::jsonb;
  v_decisions jsonb := '[]'::jsonb;
begin
  if p_content is null or jsonb_typeof(p_content) <> 'object' or pg_column_size(p_content) > 1000000
     or jsonb_typeof(coalesce(p_content -> 'agendaNotes', '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p_content -> 'decisions', '[]'::jsonb)) <> 'array' then
    raise exception 'Isi notulen tidak valid.' using errcode = '22023';
  end if;

  for v_item in select * from jsonb_array_elements(coalesce(p_content -> 'agendaNotes', '[]'::jsonb)) loop
    if jsonb_typeof(v_item) <> 'object' or coalesce(v_item ->> 'agendaOrder', '') !~ '^[0-9]{1,4}$' then
      raise exception 'Catatan agenda tidak valid.' using errcode = '22023';
    end if;

    v_order := (v_item ->> 'agendaOrder')::integer;

    if v_order = any (v_orders)
       or not exists (select 1 from public.meeting_agendas a where a.meeting_id = p_meeting and a.position = v_order) then
      raise exception 'Catatan agenda tidak sesuai dengan agenda rapat. Muat ulang lalu coba lagi.' using errcode = '22023';
    end if;

    v_orders := v_orders || v_order;
    v_notes := v_notes || jsonb_build_array(jsonb_build_object('agendaOrder', v_order, 'discussion', public.minute_text(v_item, 'discussion', 5000, 'Pembahasan agenda')));
  end loop;

  if jsonb_array_length(coalesce(p_content -> 'decisions', '[]'::jsonb)) > 100 then
    raise exception 'Keputusan terlalu banyak.' using errcode = '22023';
  end if;

  for v_item in select * from jsonb_array_elements(coalesce(p_content -> 'decisions', '[]'::jsonb)) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Keputusan tidak valid.' using errcode = '22023';
    end if;

    v_id := coalesce(nullif(v_item ->> 'id', ''), gen_random_uuid()::text);
    v_owner := coalesce(v_item ->> 'ownerId', '');

    if v_id !~ '^[A-Za-z0-9_-]{1,64}$' or v_id = any (v_ids) then
      raise exception 'ID keputusan harus unik di dalam notulen.' using errcode = '22023';
    end if;
    if v_owner <> '' and not (v_owner ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        and exists (select 1 from public.profiles p where p.id = v_owner::uuid and p.is_active)) then
      raise exception 'Penanggung jawab keputusan harus pengguna aktif.' using errcode = '22023';
    end if;
    if v_item -> 'needsAction' is not null and jsonb_typeof(v_item -> 'needsAction') <> 'boolean' then
      raise exception 'Keputusan tidak valid.' using errcode = '22023';
    end if;

    v_ids := v_ids || v_id;
    v_decisions := v_decisions || jsonb_build_array(jsonb_build_object(
      'id', v_id,
      'text', public.minute_text(v_item, 'text', 1000, 'Rumusan keputusan'),
      'basis', public.minute_text(v_item, 'basis', 1000, 'Dasar keputusan'),
      'needsAction', coalesce((v_item ->> 'needsAction')::boolean, true),
      'category', public.minute_text(v_item, 'category', 60, 'Kategori keputusan'),
      'ownerId', v_owner));
  end loop;

  return jsonb_build_object(
    'agendaNotes', v_notes,
    'conclusion', public.minute_text(p_content, 'conclusion', 5000, 'Kesimpulan'),
    'obstacles', public.minute_text(p_content, 'obstacles', 5000, 'Kendala'),
    'recommendations', public.minute_text(p_content, 'recommendations', 5000, 'Rekomendasi'),
    'decisions', v_decisions);
end;
$$;

-- Sama dengan 20261125000000; hanya validasi isi dipindahkan ke minute_clean_content.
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
  if v_m.notetaker_id is distinct from v_uid or not public.can_view_meeting(p_meeting) then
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

-- Pembantu internal: notifikasi bertujuan halaman notulen. Penerima unik, aktif, bukan pelaku.
create function public.notify_minute(p_meeting uuid, p_recipients uuid[], p_kind text, p_message text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (recipient_id, kind, entity_type, meeting_id, message)
  select distinct u, p_kind, 'minute', p_meeting, left(p_message, 2000)
    from unnest(coalesce(p_recipients, '{}')) as u
    join public.profiles p on p.id = u and p.is_active
   where u is distinct from (select auth.uid());
$$;

-- Jumlah keputusan "memerlukan tindak lanjut" yang belum punya tindak lanjut. Modul tindak lanjut menggantinya.
create function public.minute_awaiting_follow_up(p_meeting uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
    from public.meeting_minutes mm, jsonb_array_elements(coalesce(mm.content -> 'decisions', '[]'::jsonb)) d
   where mm.meeting_id = p_meeting and coalesce((d ->> 'needsAction')::boolean, false);
$$;

-- Ajukan untuk tinjauan: simpan isi, buat versi, beri tahu pimpinan. Mengembalikan nomor versi.
create function public.minute_submit(p_meeting uuid, p_expected_version integer, p_content jsonb)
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
  if v_m.notetaker_id is distinct from v_uid or not public.can_view_meeting(p_meeting) then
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

-- p_decision: 'approve' | 'revise' | 'reject'. Mengembalikan jumlah keputusan yang belum bertindak lanjut (hanya saat setuju).
create function public.minute_review(p_meeting uuid, p_expected_version integer, p_decision text, p_note text)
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
    perform public.notify_minute(p_meeting, array[v_m.notetaker_id], 'notulen-revisi',
      'Notulen "' || v_m.title || '" ' || case when p_decision = 'revise' then 'perlu direvisi' else 'ditolak' end || ': ' || v_note);
  end if;

  return v_awaiting;
end;
$$;

-- Amandemen setelah persetujuan: kembali ke Draf; versi yang disetujui tetap tersimpan.
create function public.minute_amend(p_meeting uuid, p_expected_version integer, p_reason text)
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
  if (v_m.notetaker_id is distinct from v_uid and v_m.leader_id is distinct from v_uid) or not public.can_view_meeting(p_meeting) then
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

revoke all on function public.minute_clean_content(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.notify_minute(uuid, uuid[], text, text) from public, anon, authenticated;
revoke all on function public.minute_awaiting_follow_up(uuid) from public, anon, authenticated;
revoke all on function public.minute_submit(uuid, integer, jsonb) from public, anon;
revoke all on function public.minute_review(uuid, integer, text, text) from public, anon;
revoke all on function public.minute_amend(uuid, integer, text) from public, anon;
grant execute on function public.minute_submit(uuid, integer, jsonb) to authenticated;
grant execute on function public.minute_review(uuid, integer, text, text) to authenticated;
grant execute on function public.minute_amend(uuid, integer, text) to authenticated;

commit;

-- =====================================================================
-- ROLLBACK MANUAL (hanya bila diminta; menghapus semua versi tersimpan):
--   drop function public.minute_submit(uuid, integer, jsonb), public.minute_review(uuid, integer, text, text),
--     public.minute_amend(uuid, integer, text), public.notify_minute(uuid, uuid[], text, text),
--     public.minute_awaiting_follow_up(uuid);
--   jalankan ulang definisi minute_save_draft dari 20261125000000, lalu drop function public.minute_clean_content(uuid, jsonb);
--   drop table public.minute_versions;
--   alter table public.meeting_minutes drop column approved_by, drop column approved_at;
--   Notulen yang berstatus selain draft tidak dapat diubah lagi setelah rollback.
-- =====================================================================
