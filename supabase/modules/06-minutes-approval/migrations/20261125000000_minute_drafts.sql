-- =====================================================================
-- YP-MMS — modul notulen: draf notulen tersimpan (FR-007)
-- Prasyarat: modul rapat (can_view_meeting, meeting_label), audit (write_audit).
--
-- Acuan perilaku: Mode Demo (saveMinuteDraft, canEditMinute, canViewMeeting).
--   * Satu notulen per rapat. Terlihat oleh siapa pun yang boleh melihat rapatnya (draf dan riwayat).
--   * Hanya notulis yang SEDANG ditugaskan yang dapat menyimpan, selama status draft/revisi/ditolak, pada rapat
--     yang tidak dibatalkan (dijadwalkan, berlangsung, atau selesai). Draf boleh belum lengkap.
--   * Penyimpanan pertama mencatat peristiwa "Notulen dibuat". Demo membuat versi hanya saat pengajuan (tahap
--     berikutnya), sehingga draf belum berversi; row_version mencegah menimpa simpanan yang lebih baru (YP001).
--   * Audit tanpa isi notulen; label netral untuk rapat Rahasia. Tidak ada notifikasi untuk draf.
-- Pengajuan, tinjauan, persetujuan, dan amandemen BELUM ada di database.
-- =====================================================================

begin;

do $guard$
begin
  if to_regprocedure('public.can_view_meeting(uuid)') is null or to_regprocedure('public.meeting_label(public.meeting_classification, text)') is null then
    raise exception 'Fungsi rapat belum ada; terapkan modul rapat lebih dahulu.';
  end if;
end
$guard$;

create type public.minute_status as enum ('draft', 'menunggu_review', 'revisi', 'ditolak', 'disetujui');

create table public.meeting_minutes (
  meeting_id  uuid primary key references public.meetings (id) on delete cascade,
  status      public.minute_status not null default 'draft',
  -- Isi yang sudah divalidasi fungsi: agendaNotes, conclusion, obstacles, recommendations, decisions.
  content     jsonb not null check (jsonb_typeof(content) = 'object'),
  row_version integer not null default 1,
  created_by  uuid not null,
  updated_by  uuid not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.minute_events (
  id         bigint generated always as identity primary key,
  meeting_id uuid not null references public.meeting_minutes (meeting_id) on delete cascade,
  at         timestamptz not null default now(),
  actor_id   uuid not null,
  action     text not null check (char_length(action) between 1 and 100),
  note       text check (note is null or char_length(note) <= 2000)
);

create index minute_events_meeting_idx on public.minute_events (meeting_id, at desc);

create function public.minute_events_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Riwayat notulen tidak dapat diubah.';
end;
$$;

create trigger minute_events_no_change
  before update on public.minute_events
  for each row execute function public.minute_events_immutable();

alter table public.meeting_minutes enable row level security;
alter table public.minute_events enable row level security;

create policy "meeting_minutes_select" on public.meeting_minutes
  for select to authenticated using ((select public.can_view_meeting(meeting_id)));
create policy "minute_events_select" on public.minute_events
  for select to authenticated using ((select public.can_view_meeting(meeting_id)));

revoke all on public.meeting_minutes, public.minute_events from anon, authenticated;
grant select on public.meeting_minutes, public.minute_events to authenticated;

-- Satu teks pendek/panjang dari objek JSON: harus teks (atau tidak ada), dalam batas panjang.
create function public.minute_text(p_source jsonb, p_key text, p_max integer, p_label text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_source -> p_key is null or jsonb_typeof(p_source -> p_key) = 'null' then
    return '';
  end if;
  if jsonb_typeof(p_source -> p_key) <> 'string' or char_length(p_source ->> p_key) > p_max then
    raise exception '% tidak valid atau terlalu panjang.', p_label using errcode = '22023';
  end if;

  return p_source ->> p_key;
end;
$$;

-- p_expected_version: 0 bila pemanggil melihat "belum ada notulen". Mengembalikan versi baru.
create function public.minute_save_draft(p_meeting uuid, p_expected_version integer, p_content jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := (select auth.uid());
  v_m         public.meetings;
  v_old       public.meeting_minutes;
  v_exists    boolean;
  v_item      jsonb;
  v_order     integer;
  v_id        text;
  v_owner     text;
  v_orders    integer[] := '{}';
  v_ids       text[] := '{}';
  v_notes     jsonb := '[]'::jsonb;
  v_decisions jsonb := '[]'::jsonb;
  v_content   jsonb;
  v_new       integer;
begin
  if v_uid is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;

  -- Mengunci rapat menyerialkan penyimpanan pertama yang bersamaan dan pergantian notulis.
  select * into v_m from public.meetings where id = p_meeting for update;

  if v_m.status = 'dibatalkan' then
    raise exception 'Rapat ini sudah dibatalkan.' using errcode = '55000';
  end if;
  if v_m.notetaker_id is distinct from v_uid then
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

  v_content := jsonb_build_object(
    'agendaNotes', v_notes,
    'conclusion', public.minute_text(p_content, 'conclusion', 5000, 'Kesimpulan'),
    'obstacles', public.minute_text(p_content, 'obstacles', 5000, 'Kendala'),
    'recommendations', public.minute_text(p_content, 'recommendations', 5000, 'Rekomendasi'),
    'decisions', v_decisions);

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

revoke all on function public.minute_events_immutable() from public, anon, authenticated;
revoke all on function public.minute_text(jsonb, text, integer, text) from public, anon, authenticated;
revoke all on function public.minute_save_draft(uuid, integer, jsonb) from public, anon;
grant execute on function public.minute_save_draft(uuid, integer, jsonb) to authenticated;

commit;

-- =====================================================================
-- ROLLBACK MANUAL (hanya bila diminta; menghapus semua draf tersimpan):
--   drop function public.minute_save_draft(uuid, integer, jsonb), public.minute_text(jsonb, text, integer, text);
--   drop table public.minute_events, public.meeting_minutes;
--   drop function public.minute_events_immutable();
--   drop type public.minute_status;
-- =====================================================================
