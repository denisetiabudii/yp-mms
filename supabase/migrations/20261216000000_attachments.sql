-- =====================================================================
-- YP-MMS — lampiran notulen dan bukti penyelesaian di penyimpanan privat (PRD FR-007, FR-010, 8.1, 8.2, 9 Privasi, 15.2)
-- Prasyarat: modul rapat, notulen, tindak lanjut (sampai 20261215000000).
--
--   * Bucket privat `attachments` (tidak publik). Unduhan hanya lewat URL bertanda tangan berumur pendek yang dibuat server
--     dengan sesi pengguna; kebijakan penyimpanan memeriksa wewenang atas rapat/tugas yang bersangkutan.
--   * Metadata di `attachments`: satu baris per berkas, dihapus lunak (berkas tidak dibuang dari penyimpanan: jejak dan retensi
--     menunggu keputusan pemilik, N6/PD-8). Setiap tambah/hapus diaudit tanpa judul rapat.
--   * Batas ukuran dan jenis berkas ada di pengaturan (app_settings) dan dapat diubah Super Admin; nilai awal konservatif
--     (10 MB; pdf, gambar, dokumen kantor, teks) adalah ASUMSI sampai pemilik menetapkannya (N6).
--   * Lampiran notulen: notulis atau pengelola rapat, selama notulen belum disetujui (aturan 10.5: setelah disetujui hanya
--     lewat amandemen). Bukti tugas: PIC atau pengelola tugas selama tugas masih terbuka.
--   * Pembacaan mengikuti can_view_meeting / can_view_action, sehingga rapat Rahasia dan tugas di luar cakupan tidak terbuka.
-- =====================================================================

begin;

insert into public.app_settings (key, value, description) values
  ('attachment_max_mb', '10'::jsonb, 'Ukuran maksimum satu lampiran (MB).'),
  ('attachment_allowed_types', '["pdf","jpg","jpeg","png","webp","docx","xlsx","pptx","txt"]'::jsonb, 'Ekstensi berkas yang diizinkan.')
on conflict (key) do nothing;

create table public.attachments (
  id           uuid primary key default gen_random_uuid(),
  kind         text not null check (kind in ('lampiran', 'bukti')),
  meeting_id   uuid references public.meetings (id) on delete cascade,
  action_id    uuid references public.action_items (id) on delete cascade,
  storage_path text not null unique check (char_length(storage_path) between 20 and 400),
  file_name    text not null check (char_length(file_name) between 1 and 180),
  mime_type    text not null check (char_length(mime_type) between 3 and 120),
  size_bytes   bigint not null check (size_bytes > 0),
  uploaded_by  uuid not null references public.profiles (id),
  created_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  deleted_by   uuid references public.profiles (id),
  check ((meeting_id is not null) <> (action_id is not null)),
  check ((kind = 'lampiran') = (meeting_id is not null))
);

create index attachments_meeting_idx on public.attachments (meeting_id, created_at) where meeting_id is not null;
create index attachments_action_idx on public.attachments (action_id, created_at) where action_id is not null;

alter table public.attachments enable row level security;

create policy "attachments_select" on public.attachments
  for select to authenticated using (
    deleted_at is null
    and ((meeting_id is not null and (select public.can_view_meeting(meeting_id)))
         or (action_id is not null and (select public.can_view_action(action_id)))));

revoke all on public.attachments from anon, authenticated;
grant select on public.attachments to authenticated;

-- Batas yang berlaku (dibaca pengguna mana pun yang masuk, agar formulir memberi pesan yang tepat).
create function public.attachment_limits()
returns table (max_mb integer, allowed text[])
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select (s.value #>> '{}')::integer from public.app_settings s where s.key = 'attachment_max_mb'), 10),
         coalesce((select array(select jsonb_array_elements_text(s.value)) from public.app_settings s where s.key = 'attachment_allowed_types'),
                  array['pdf','jpg','jpeg','png','webp','docx','xlsx','pptx','txt']);
$$;

revoke all on function public.attachment_limits() from public, anon;
grant execute on function public.attachment_limits() to authenticated;

-- Wewenang menambah: 'm/<rapat>/...' (lampiran notulen) atau 'a/<tugas>/...' (bukti). Dipakai fungsi pendaftaran dan kebijakan penyimpanan.
create function public.attachment_can_add(p_kind text, p_target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_kind
    when 'meeting' then coalesce((
      select (m.notetaker_id = (select auth.uid()) or public.can_manage_meeting(m.id))
             and m.deleted_at is null and m.status <> 'dibatalkan'
             and not exists (select 1 from public.meeting_minutes mm where mm.meeting_id = m.id and mm.status = 'disetujui')
        from public.meetings m where m.id = p_target and public.is_workflow_user()), false)
    when 'action' then coalesce((
      select (a.pic_id = (select auth.uid()) or public.can_manage_action(a.id))
             and a.status not in ('selesai', 'dibatalkan')
        from public.action_items a where a.id = p_target and public.is_workflow_user()), false)
    else false end;
$$;

revoke all on function public.attachment_can_add(text, uuid) from public, anon;
grant execute on function public.attachment_can_add(text, uuid) to authenticated;

-- 'm/<uuid>/<berkas>' -> ('meeting', uuid); 'a/<uuid>/<berkas>' -> ('action', uuid); selain itu null.
create function public.attachment_path_target(p_path text)
returns table (kind text, target uuid)
language sql
immutable
set search_path = ''
as $$
  select case split_part(p_path, '/', 1) when 'm' then 'meeting' when 'a' then 'action' end,
         case when split_part(p_path, '/', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then split_part(p_path, '/', 2)::uuid end
   where split_part(p_path, '/', 1) in ('m', 'a') and split_part(p_path, '/', 3) <> '' and p_path !~ '\.\.';
$$;

revoke all on function public.attachment_path_target(text) from public, anon;
grant execute on function public.attachment_path_target(text) to authenticated;

-- Mendaftarkan berkas yang SUDAH diunggah pengguna ke penyimpanan. Memeriksa wewenang, batas, jenis, dan (bila ada) keberadaan objek.
create function public.attachment_register(p_path text, p_name text, p_mime text, p_size bigint)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_kind   text;
  v_target uuid;
  v_ext    text := lower(substring(coalesce(p_name, '') from '\.([A-Za-z0-9]{1,8})$'));
  v_max    integer;
  v_allow  text[];
  v_id     uuid;
  v_exists boolean := true;
begin
  if v_uid is null or not public.is_session_valid() or not public.is_workflow_user() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select t.kind, t.target into v_kind, v_target from public.attachment_path_target(p_path) t;

  if v_kind is null or v_target is null or not public.attachment_can_add(v_kind, v_target) then
    raise exception 'Tidak berwenang menambah lampiran di sini.' using errcode = '42501';
  end if;

  select l.max_mb, l.allowed into v_max, v_allow from public.attachment_limits() l;

  if p_name is null or char_length(btrim(p_name)) not between 1 and 180 or p_mime is null or p_size is null or p_size <= 0 then
    raise exception 'Data berkas tidak valid.' using errcode = '22023';
  end if;
  if v_ext is null or not (v_ext = any (v_allow)) then
    raise exception 'Jenis berkas tidak diizinkan.' using errcode = '22023';
  end if;
  if p_size > v_max::bigint * 1024 * 1024 then
    raise exception 'Ukuran berkas melebihi batas % MB.', v_max using errcode = '22023';
  end if;

  -- Objek harus benar-benar ada di penyimpanan dengan ukuran yang sama (bila skema penyimpanan tersedia).
  if to_regclass('storage.objects') is not null then
    execute 'select exists (select 1 from storage.objects o where o.bucket_id = ''attachments'' and o.name = $1 and (o.metadata ->> ''size'')::bigint = $2)'
      into v_exists using p_path, p_size;
  end if;
  if not v_exists then
    raise exception 'Berkas belum ditemukan di penyimpanan.' using errcode = 'P0002';
  end if;

  insert into public.attachments (kind, meeting_id, action_id, storage_path, file_name, mime_type, size_bytes, uploaded_by)
  values (case v_kind when 'meeting' then 'lampiran' else 'bukti' end,
          case when v_kind = 'meeting' then v_target end, case when v_kind = 'action' then v_target end,
          p_path, btrim(p_name), left(p_mime, 120), p_size, v_uid)
  returning id into v_id;

  perform public.write_audit('Tambah', 'Lampiran', case when v_kind = 'meeting' then 'Lampiran notulen' else 'Bukti tugas' end,
    'Berkas ditambahkan (' || left(v_target::text, 8) || ').');

  return v_id;
end;
$$;

revoke all on function public.attachment_register(text, text, text, bigint) from public, anon;
grant execute on function public.attachment_register(text, text, text, bigint) to authenticated;

-- Daftar berkas satu rapat atau tugas (RLS berlaku), dengan nama pengunggah.
create function public.attachment_list(p_kind text, p_target uuid)
returns table (id uuid, kind text, file_name text, mime_type text, size_bytes bigint, uploaded_by_name text, created_at timestamptz, can_remove boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.kind, a.file_name, a.mime_type, a.size_bytes, p.full_name, a.created_at,
         (a.uploaded_by = (select auth.uid()) or public.attachment_can_add(case when a.meeting_id is not null then 'meeting' else 'action' end, coalesce(a.meeting_id, a.action_id)))
    from public.attachments a join public.profiles p on p.id = a.uploaded_by
   where a.deleted_at is null and (select public.is_session_valid())
     and ((p_kind = 'meeting' and a.meeting_id = p_target and public.can_view_meeting(p_target))
          or (p_kind = 'action' and a.action_id = p_target and public.can_view_action(p_target)))
   order by a.created_at;
$$;

revoke all on function public.attachment_list(text, uuid) from public, anon;
grant execute on function public.attachment_list(text, uuid) to authenticated;

-- Path penyimpanan untuk membuat URL bertanda tangan: hanya bila pemanggil boleh melihat berkasnya.
create function public.attachment_path(p_id uuid)
returns table (storage_path text, file_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select a.storage_path, a.file_name from public.attachments a
   where a.id = p_id and a.deleted_at is null and (select public.is_session_valid())
     and ((a.meeting_id is not null and public.can_view_meeting(a.meeting_id)) or (a.action_id is not null and public.can_view_action(a.action_id)));
$$;

revoke all on function public.attachment_path(uuid) from public, anon;
grant execute on function public.attachment_path(uuid) to authenticated;

-- Hapus lunak: pengunggah atau yang berwenang menambah; isi di penyimpanan tetap (retensi menunggu keputusan pemilik).
create function public.attachment_remove(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.attachments;
begin
  if v_uid is null or not public.is_session_valid() or not public.is_workflow_user() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select * into v_row from public.attachments a where a.id = p_id and a.deleted_at is null for update;

  if not found then
    raise exception 'Berkas tidak ditemukan.' using errcode = 'P0002';
  end if;
  if not (public.attachment_can_add(case when v_row.meeting_id is not null then 'meeting' else 'action' end, coalesce(v_row.meeting_id, v_row.action_id))
          and (v_row.uploaded_by = v_uid or public.can_manage_meeting(coalesce(v_row.meeting_id, (select a.meeting_id from public.action_items a where a.id = v_row.action_id))))) then
    raise exception 'Tidak berwenang menghapus berkas ini.' using errcode = '42501';
  end if;

  update public.attachments set deleted_at = now(), deleted_by = v_uid where id = p_id;
  perform public.write_audit('Hapus', 'Lampiran', case when v_row.meeting_id is not null then 'Lampiran notulen' else 'Bukti tugas' end,
    'Berkas dihapus dari daftar (' || left(coalesce(v_row.meeting_id, v_row.action_id)::text, 8) || ').');
end;
$$;

revoke all on function public.attachment_remove(uuid) from public, anon;
grant execute on function public.attachment_remove(uuid) to authenticated;

-- Pengaturan batas oleh Super Admin (diaudit).
create function public.admin_set_attachment_limits(p_max_mb integer, p_types text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if p_max_mb is null or p_max_mb not between 1 and 50 then
    raise exception 'Ukuran maksimum harus 1 sampai 50 MB.' using errcode = '22023';
  end if;
  if p_types is null or cardinality(p_types) not between 1 and 30 or exists (select 1 from unnest(p_types) t where t !~ '^[a-z0-9]{1,8}$')
     or exists (select 1 from unnest(p_types) t where t in ('exe','bat','cmd','com','msi','js','vbs','ps1','sh','jar','dll','scr','html','htm','svg')) then
    raise exception 'Daftar jenis berkas tidak valid atau memuat jenis berbahaya.' using errcode = '22023';
  end if;

  update public.app_settings set value = to_jsonb(p_max_mb) where key = 'attachment_max_mb';
  update public.app_settings set value = to_jsonb(p_types) where key = 'attachment_allowed_types';
  perform public.write_audit('Ubah', 'Pengaturan', 'Batas lampiran', 'Batas ukuran dan jenis lampiran diubah.',
    jsonb_build_array(jsonb_build_object('field', 'Ukuran maks (MB)', 'after', p_max_mb::text)));
end;
$$;

revoke all on function public.admin_set_attachment_limits(integer, text[]) from public, anon;
grant execute on function public.admin_set_attachment_limits(integer, text[]) to authenticated;

-- Penyimpanan: bucket privat dan kebijakan. Hanya bila skema penyimpanan Supabase tersedia (tidak ada pada basis uji lokal).
do $storage$
begin
  if to_regclass('storage.buckets') is not null and to_regclass('storage.objects') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('attachments', 'attachments', false, 52428800, null)
    on conflict (id) do update set public = false;

    -- Unggah: hanya pada path rapat/tugas yang boleh ditambah pemanggil.
    execute $p$create policy "attachments_upload" on storage.objects for insert to authenticated
      with check (bucket_id = 'attachments' and exists (select 1 from public.attachment_path_target(name) t where public.attachment_can_add(t.kind, t.target)))$p$;
    -- Baca (untuk URL bertanda tangan): hanya berkas terdaftar yang boleh dilihat pemanggil.
    execute $p$create policy "attachments_read" on storage.objects for select to authenticated
      using (bucket_id = 'attachments' and exists (select 1 from public.attachments a where a.storage_path = name and a.deleted_at is null
        and ((a.meeting_id is not null and public.can_view_meeting(a.meeting_id)) or (a.action_id is not null and public.can_view_action(a.action_id)))))$p$;
  end if;
end
$storage$;

commit;

-- =====================================================================
-- ROLLBACK MANUAL: drop policy "attachments_upload", "attachments_read" on storage.objects (bila ada); drop function
--   public.admin_set_attachment_limits(integer, text[]), attachment_remove(uuid), attachment_path(uuid), attachment_list(text, uuid),
--   attachment_register(text, text, text, bigint), attachment_path_target(text), attachment_can_add(text, uuid),
--   attachment_limits(); drop table public.attachments; delete dari app_settings kunci attachment_*; bucket 'attachments' dibiarkan
--   (berisi berkas pengguna) dan baru boleh dihapus setelah diekspor.
-- =====================================================================
