-- Notulen rapat Rahasia hanya untuk yang hadir (2026-12-17, keputusan pemilik; tahap 2A aturan klasifikasi).
-- Sebelumnya siapa pun yang boleh melihat rapat (termasuk undangan yang tidak hadir) juga membaca notulennya. Sekarang untuk rapat
-- Rahasia, DETAIL rapat tetap terlihat oleh yang diundang, tetapi NOTULEN (isi, versi, riwayat, lampiran setelah ada notulen)
-- hanya untuk:
--   * peserta yang kehadirannya "Hadir", "Online", atau "Terlambat",
--   * pimpinan rapat, termasuk pimpinan lama yang sudah diganti karena tidak hadir,
--   * CEO (haknya tidak berubah),
--   * yang diberi akses eksplisit atau akses sementara yang masih berlaku.
--   * notulis yang ditunjuk, selama belum tercatat "Izin", "Sakit", atau "Tidak hadir" (ia harus dapat membuka drafnya sendiri
--     sebelum absensi diisi).
-- Isi notulen rapat Rahasia juga dikeluarkan dari indeks pencarian; judul, peserta, dan agenda tetap dapat dicari seperti daftar rapat.
-- Rapat Umum dan Internal tidak berubah. Aturan menulis notulen tidak diubah di sini.
--
-- Prasyarat: 20270217000000 (dan can_view_meeting, meeting_access, temp_access).

alter table public.meetings add column if not exists former_leader_ids uuid[] not null default '{}';

create or replace function public.meetings_keep_former_leader()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.leader_id is distinct from old.leader_id and old.leader_id is not null and not (old.leader_id = any (new.former_leader_ids)) then
    new.former_leader_ids := new.former_leader_ids || old.leader_id;
  end if;
  return new;
end;
$$;

revoke all on function public.meetings_keep_former_leader() from public, anon, authenticated;

create or replace trigger meetings_former_leader
  before update of leader_id on public.meetings
  for each row execute function public.meetings_keep_former_leader();

create or replace function public.can_view_minute(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.can_view_meeting(p_meeting)
     and exists (
       select 1 from public.meetings m
        where m.id = p_meeting
          and (
            m.classification <> 'rahasia'
            or public.my_role() = 'ceo'
            or m.leader_id = (select auth.uid())
            or (select auth.uid()) = any (m.former_leader_ids)
            or exists (select 1 from public.meeting_participants mp
                        where mp.meeting_id = m.id and mp.user_id = (select auth.uid()) and mp.attendance_status in ('Hadir', 'Online', 'Terlambat'))
            or (m.notetaker_id = (select auth.uid())
                and not exists (select 1 from public.meeting_participants mp
                                 where mp.meeting_id = m.id and mp.user_id = m.notetaker_id and mp.attendance_status in ('Izin', 'Sakit', 'Tidak hadir')))
            or exists (select 1 from public.meeting_access ma where ma.meeting_id = m.id and ma.user_id = (select auth.uid()))
            or exists (select 1 from public.temp_access ta
                        where ta.meeting_id = m.id and ta.requester_id = (select auth.uid()) and ta.status = 'approved' and ta.expires_at > now())
          )
     );
$$;

-- Lampiran: bahan rapat tetap terlihat oleh undangan; begitu ada notulen, mengikuti hak membaca notulen.
create or replace function public.can_view_meeting_files(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.can_view_minute(p_meeting)
      or (public.can_view_meeting(p_meeting) and not exists (select 1 from public.meeting_minutes mm where mm.meeting_id = p_meeting));
$$;

revoke all on function public.can_view_minute(uuid), public.can_view_meeting_files(uuid) from public, anon;
grant execute on function public.can_view_minute(uuid), public.can_view_meeting_files(uuid) to authenticated;

alter policy "meeting_minutes_select" on public.meeting_minutes using ((select public.can_view_minute(meeting_id)));
alter policy "minute_versions_select" on public.minute_versions using ((select public.can_view_minute(meeting_id)));
alter policy "minute_events_select" on public.minute_events using ((select public.can_view_minute(meeting_id)));

alter policy "attachments_select" on public.attachments
  using (deleted_at is null
         and ((meeting_id is not null and exists (select 1 from public.meetings m where m.id = attachments.meeting_id) and public.can_view_meeting_files(meeting_id))
              or (action_id is not null and exists (select 1 from public.action_items a where a.id = attachments.action_id))));

-- Fungsi dan aturan penyimpanan berikut melewati RLS tabel lampiran, jadi harus memakai aturan yang sama.
create or replace function public.attachment_list(p_kind text, p_target uuid)
returns table (id uuid, kind text, file_name text, mime_type text, size_bytes bigint, uploaded_by_name text, created_at timestamptz, can_remove boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.kind, a.file_name, a.mime_type, a.size_bytes, p.full_name, a.created_at,
         case when a.meeting_id is not null
              then public.attachment_can_add('meeting', a.meeting_id)
              else (a.uploaded_by = (select auth.uid()) or public.attachment_can_add('action', a.action_id)) end
    from public.attachments a join public.profiles p on p.id = a.uploaded_by
   where a.deleted_at is null and (select public.is_session_valid())
     and ((p_kind = 'meeting' and a.meeting_id = p_target and public.can_view_meeting_files(p_target))
          or (p_kind = 'action' and a.action_id = p_target and public.can_view_action(p_target)))
   order by a.created_at;
$$;

create or replace function public.attachment_path(p_id uuid)
returns table (storage_path text, file_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select a.storage_path, a.file_name from public.attachments a
   where a.id = p_id and a.deleted_at is null and (select public.is_session_valid())
     and ((a.meeting_id is not null and public.can_view_meeting_files(a.meeting_id)) or (a.action_id is not null and public.can_view_action(a.action_id)));
$$;

do $storage$
begin
  if to_regclass('storage.objects') is not null and exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'attachments_read') then
    execute $p$alter policy "attachments_read" on storage.objects
      using (bucket_id = 'attachments' and exists (select 1 from public.attachments a where a.storage_path = name and a.deleted_at is null
        and ((a.meeting_id is not null and public.can_view_meeting_files(a.meeting_id)) or (a.action_id is not null and public.can_view_action(a.action_id)))))$p$;
  end if;
end
$storage$;

-- Pencarian: isi notulen rapat Rahasia tidak diindeks (baris pencarian tetap ada, sehingga rapatnya tetap muncul di daftar).
create or replace function public.meeting_search_refresh(p_meeting uuid)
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
         case when m.classification = 'rahasia' then ''
              else coalesce((select public.meeting_search_minute_text(mm.content) from public.meeting_minutes mm where mm.meeting_id = m.id and mm.status = 'disetujui'), '') end,
         now()
    from public.meetings m
    left join public.org_nodes o on o.id = m.org_node_id
    left join public.meeting_types t on t.id = m.meeting_type_id
   where m.id = p_meeting
  on conflict (meeting_id) do update
    set head = excluded.head, people = excluded.people, minute_text = excluded.minute_text, updated_at = excluded.updated_at;
end;
$$;

select public.meeting_search_refresh(m.id) from public.meetings m where m.classification = 'rahasia';

-- ROLLBACK (manual): kembalikan meeting_search_refresh ke definisi 20261217000000 lalu segarkan ulang; kembalikan keempat kebijakan ke public.can_view_meeting(meeting_id) (attachments ke definisi 20261222000000); hapus
-- pemicu meetings_former_leader, fungsi meetings_keep_former_leader, can_view_minute, can_view_meeting_files; hapus kolom former_leader_ids.
