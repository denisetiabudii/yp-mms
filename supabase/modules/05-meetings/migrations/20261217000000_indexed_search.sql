-- =====================================================================
-- YP-MMS — pencarian arsip terindeks dan penomoran halaman di server (PRD FR-012, 3.3 keterlacakan, 9 Kinerja)
-- Prasyarat: modul rapat, notulen, tindak lanjut (sampai 20261216000000).
--
--   * meeting_search: satu dokumen teks per rapat (judul, nomor, tujuan, tempat, unit, jenis, pimpinan, notulis, peserta, agenda,
--     dan ISI NOTULEN YANG SUDAH DISETUJUI) yang dijaga pemicu setiap kali sumbernya berubah. Isi notulen yang belum disetujui
--     sengaja tidak masuk indeks supaya pencarian tidak membuka draf kepada orang yang belum berhak membacanya (N2).
--   * Indeks trigram (pg_trgm) bila ekstensi tersedia: pencarian "mengandung kata" memakai indeks, bukan baca seluruh tabel.
--   * search_meetings(): pencarian + penyaring + halaman di basis data, berjalan sebagai PEMANGGIL sehingga RLS (can_view_meeting)
--     menentukan barisnya: rapat Rahasia tidak pernah muncul bagi yang tidak berhak. Mengembalikan total untuk penomoran halaman.
--   * search_index_stats(): jumlah rapat dan yang sudah terindeks (indikator keterlacakan 100%), hanya Super Admin.
-- =====================================================================

begin;

do $ext$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_trgm') then
    create extension if not exists pg_trgm;
  end if;
exception when others then
  raise notice 'pg_trgm tidak dapat diaktifkan (%): pencarian tetap berfungsi tanpa indeks trigram.', sqlerrm;
end
$ext$;

create table public.meeting_search (
  meeting_id uuid primary key references public.meetings (id) on delete cascade,
  head       text not null default '',
  people     text not null default '',
  minute_text text not null default '',
  doc        text generated always as (lower(head || ' ' || people || ' ' || minute_text)) stored,
  updated_at timestamptz not null default now()
);

alter table public.meeting_search enable row level security;

create policy "meeting_search_select" on public.meeting_search
  for select to authenticated using ((select public.can_view_meeting(meeting_id)));

revoke all on public.meeting_search from anon, authenticated;
grant select on public.meeting_search to authenticated;

do $idx$
begin
  if exists (select 1 from pg_extension where extname = 'pg_trgm') then
    begin
      execute 'create index meeting_search_doc_trgm on public.meeting_search using gin (doc public.gin_trgm_ops)';
    exception when others then
      begin
        execute 'create index meeting_search_doc_trgm on public.meeting_search using gin (doc extensions.gin_trgm_ops)';
      exception when others then
        raise notice 'Indeks trigram tidak dapat dibuat (%): pencarian tetap berfungsi tanpa indeks.', sqlerrm;
      end;
    end;
  end if;
end
$idx$;

create index meetings_starts_idx on public.meetings (starts_at desc) where deleted_at is null;
create index meetings_status_idx on public.meetings (status, starts_at desc) where deleted_at is null;

-- Teks isi notulen (hanya yang disetujui) dari JSON: pembahasan per agenda, kesimpulan, kendala, rekomendasi, keputusan.
create function public.meeting_search_minute_text(p_content jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(string_agg(t, ' '), '') from (
    select n ->> k as t from jsonb_array_elements(case when jsonb_typeof(p_content -> 'agendaNotes') = 'array' then p_content -> 'agendaNotes' else '[]'::jsonb end) n,
           unnest(array['discussion','keyPoints','facts','inputs','issues']) k
    union all select p_content ->> 'conclusion' union all select p_content ->> 'obstacles' union all select p_content ->> 'recommendations'
    union all select d ->> 'text' from jsonb_array_elements(case when jsonb_typeof(p_content -> 'decisions') = 'array' then p_content -> 'decisions' else '[]'::jsonb end) d
    union all select d ->> 'basis' from jsonb_array_elements(case when jsonb_typeof(p_content -> 'decisions') = 'array' then p_content -> 'decisions' else '[]'::jsonb end) d
  ) x where t is not null and btrim(t) <> '';
$$;

revoke all on function public.meeting_search_minute_text(jsonb) from public, anon, authenticated;

create function public.meeting_search_refresh(p_meeting uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.meetings m where m.id = p_meeting) then
    delete from public.meeting_search where meeting_id = p_meeting;

    return;
  end if;

  insert into public.meeting_search (meeting_id, head, people, minute_text, updated_at)
  select m.id,
         concat_ws(' ', m.title, m.meeting_number, m.purpose, m.location, o.name, t.name,
                   (select p.full_name from public.profiles p where p.id = m.leader_id),
                   (select p.full_name from public.profiles p where p.id = m.notetaker_id),
                   (select string_agg(a.topic, ' ') from public.meeting_agendas a where a.meeting_id = m.id)),
         coalesce((select string_agg(p.full_name, ' ') from public.meeting_participants mp join public.profiles p on p.id = mp.user_id where mp.meeting_id = m.id), ''),
         coalesce((select public.meeting_search_minute_text(mm.content) from public.meeting_minutes mm where mm.meeting_id = m.id and mm.status = 'disetujui'), ''),
         now()
    from public.meetings m
    left join public.org_nodes o on o.id = m.org_node_id
    left join public.meeting_types t on t.id = m.meeting_type_id
   where m.id = p_meeting
  on conflict (meeting_id) do update
    set head = excluded.head, people = excluded.people, minute_text = excluded.minute_text, updated_at = excluded.updated_at;
end;
$$;

revoke all on function public.meeting_search_refresh(uuid) from public, anon, authenticated;
grant execute on function public.meeting_search_refresh(uuid) to service_role;

create function public.meeting_search_touch()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  -- Cabang terpisah: PL/pgSQL menolak merujuk kolom yang tidak ada pada tabel pemicu, walau cabangnya tidak dipakai.
  if tg_table_name = 'meetings' then
    v_id := case when tg_op = 'DELETE' then old.id else new.id end;
  else
    execute 'select ($1).meeting_id' into v_id using case when tg_op = 'DELETE' then old else new end;
  end if;

  perform public.meeting_search_refresh(v_id);

  return null;
end;
$$;

revoke all on function public.meeting_search_touch() from public, anon, authenticated;

create trigger meeting_search_meetings after insert or update on public.meetings for each row execute function public.meeting_search_touch();
create trigger meeting_search_participants after insert or update or delete on public.meeting_participants for each row execute function public.meeting_search_touch();
create trigger meeting_search_agendas after insert or update or delete on public.meeting_agendas for each row execute function public.meeting_search_touch();
create trigger meeting_search_minutes after insert or update on public.meeting_minutes for each row execute function public.meeting_search_touch();

-- Isi awal untuk rapat yang sudah ada.
select public.meeting_search_refresh(m.id) from public.meetings m;

-- Menurunkan p_root dari simpul organisasi: simpul itu sendiri atau turunannya.
create function public.org_within(p_node uuid, p_root uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  with recursive up as (
    select n.id, n.parent_id from public.org_nodes n where n.id = p_node
    union all
    select n.id, n.parent_id from public.org_nodes n join up on n.id = up.parent_id
  )
  select exists (select 1 from up where up.id = p_root);
$$;

revoke all on function public.org_within(uuid, uuid) from public, anon;
grant execute on function public.org_within(uuid, uuid) to authenticated;

-- Pencarian + penyaring + halaman. Berjalan sebagai pemanggil: RLS (can_view_meeting) menentukan baris yang mungkin muncul.
create function public.search_meetings(
  p_q text default null, p_org uuid default null, p_type text default null, p_class text default null,
  p_status text default null, p_minute text default null, p_participant uuid default null,
  p_from date default null, p_to date default null, p_archived boolean default false,
  p_limit integer default 20, p_offset integer default 0)
returns table (meeting_id uuid, total bigint, matched_in text)
language sql
stable
security invoker
set search_path = ''
as $$
  with terms as (
    select array_agg(lower(replace(replace(replace(t, '\', '\\'), '%', '\%'), '_', '\_'))) as t
      from regexp_split_to_table(btrim(coalesce(p_q, '')), '\s+') t where t <> ''
  ), base as (
    select m.id, m.starts_at, s.head, s.people, s.minute_text
      from public.meetings m
      join public.meeting_search s on s.meeting_id = m.id
     where m.deleted_at is null
       and (select public.is_session_valid())
       and (not p_archived or m.status in ('selesai', 'dibatalkan'))
       and (p_status is null or m.status::text = p_status)
       and (p_class is null or m.classification::text = p_class)
       and (p_type is null or exists (select 1 from public.meeting_types t where t.id = m.meeting_type_id and t.code = p_type))
       and (p_org is null or public.org_within(m.org_node_id, p_org))
       and (p_participant is null or exists (select 1 from public.meeting_participants mp where mp.meeting_id = m.id and mp.user_id = p_participant))
       and (p_minute is null or (p_minute = 'tanpa' and not exists (select 1 from public.meeting_minutes mm where mm.meeting_id = m.id))
            or exists (select 1 from public.meeting_minutes mm where mm.meeting_id = m.id and mm.status::text = p_minute))
       and (p_from is null or (m.starts_at at time zone 'Asia/Jakarta')::date >= p_from)
       and (p_to is null or (m.starts_at at time zone 'Asia/Jakarta')::date <= p_to)
       and (select coalesce(bool_and(s.doc like '%' || x || '%' escape '\'), true) from terms, unnest(terms.t) x)
  )
  select b.id,
         count(*) over () as total,
         case when coalesce(btrim(p_q), '') = '' then null
              when (select bool_and(lower(b.head) like '%' || x || '%' escape '\') from terms, unnest(terms.t) x) then 'judul'
              when (select bool_and(lower(b.head || ' ' || b.people) like '%' || x || '%' escape '\') from terms, unnest(terms.t) x) then 'peserta'
              else 'notulen' end
    from base b
   order by b.starts_at desc, b.id
   limit greatest(1, least(coalesce(p_limit, 20), 100)) offset greatest(0, coalesce(p_offset, 0));
$$;

revoke all on function public.search_meetings(text, uuid, text, text, text, text, uuid, date, date, boolean, integer, integer) from public, anon;
grant execute on function public.search_meetings(text, uuid, text, text, text, text, uuid, date, date, boolean, integer, integer) to authenticated;

-- Indikator keterlacakan: setiap rapat harus punya dokumen pencarian.
create function public.search_index_stats()
returns table (meetings bigint, indexed bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select (select count(*) from public.meetings where deleted_at is null),
         (select count(*) from public.meeting_search s join public.meetings m on m.id = s.meeting_id where m.deleted_at is null)
   where public.is_super_admin();
$$;

revoke all on function public.search_index_stats() from public, anon;
grant execute on function public.search_index_stats() to authenticated;

commit;

-- =====================================================================
-- ROLLBACK MANUAL: drop trigger meeting_search_meetings/participants/agendas/minutes pada tabelnya masing-masing; drop function
--   public.search_index_stats(), search_meetings(...), org_within(uuid, uuid), meeting_search_touch(), meeting_search_refresh(uuid),
--   meeting_search_minute_text(jsonb); drop table public.meeting_search; drop index meetings_starts_idx, meetings_status_idx.
-- =====================================================================
