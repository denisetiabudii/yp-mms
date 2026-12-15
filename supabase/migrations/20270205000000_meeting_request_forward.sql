-- =====================================================================
-- Meneruskan pengajuan rapat (2026-12-15). CEO tidak membuat rapat, jadi selain menolak ia dapat MENERUSKAN pengajuan kepada
-- yang berwenang membuat rapat tingkat grup, dengan catatan. Pengajuan tetap menunggu sampai dijadwalkan atau ditolak.
-- Prasyarat: 20270203000000.
-- =====================================================================

begin;

alter table public.meeting_requests
  add column forwarded_by   uuid references public.profiles (id) on delete set null,
  add column forwarded_at   timestamptz,
  add column forwarded_note text check (forwarded_note is null or char_length(forwarded_note) <= 1000);

create function public.meeting_request_forward(p_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r        public.meeting_requests%rowtype;
  v_note   text := left(nullif(btrim(coalesce(p_note, '')), ''), 1000);
  v_from   text;
  v_to     uuid[];
begin
  if not (public.meeting_request_processor() and public.my_role() = 'ceo') then
    raise exception 'Hanya CEO yang meneruskan pengajuan.' using errcode = '42501';
  end if;

  select * into r from public.meeting_requests x where x.id = p_id for update;
  if not found or r.status <> 'diajukan' then
    raise exception 'Pengajuan ini sudah diputuskan atau tidak ada.' using errcode = 'P0002';
  end if;
  if r.forwarded_at is not null then
    raise exception 'Pengajuan ini sudah diteruskan.' using errcode = '22023';
  end if;

  v_to := array(
    select p.id from public.profiles p
     where p.is_active and p.role in ('direktur_unit', 'manager', 'kepala_divisi')
       and exists (select 1 from public.user_assignments a where a.user_id = p.id and a.org_node_id = public.meeting_group_node())
  );
  if cardinality(v_to) = 0 then
    raise exception 'Belum ada yang berwenang membuat rapat tingkat grup. Minta administrator menugaskannya lebih dahulu.' using errcode = '22023';
  end if;

  update public.meeting_requests x set forwarded_by = (select auth.uid()), forwarded_at = now(), forwarded_note = v_note where x.id = p_id;

  select p.full_name into v_from from public.profiles p where p.id = (select auth.uid());

  perform public.notify_links(v_to, 'CEO meneruskan pengajuan rapat',
    v_from || ' meneruskan pengajuan rapat "' || r.title || '" untuk dijadwalkan.' || coalesce(' Catatan: ' || v_note, ''),
    jsonb_build_array(jsonb_build_object('label', 'Jadwalkan rapat', 'href', '/pengajuan-rapat')));
  perform public.notify_links(array[r.requested_by], 'Pengajuan rapat diteruskan',
    'Pengajuan rapat "' || r.title || '" diteruskan CEO kepada yang berwenang untuk dijadwalkan.',
    jsonb_build_array(jsonb_build_object('label', 'Lihat pengajuan', 'href', '/pengajuan-rapat')));
  perform set_config('yp.audit_entity', p_id::text, true);
  perform public.write_audit('Teruskan pengajuan rapat', 'Rapat', r.title, 'Pengajuan rapat diteruskan kepada pembuat rapat tingkat grup.');
end;
$$;

revoke all on function public.meeting_request_forward(uuid, text) from public, anon;
grant execute on function public.meeting_request_forward(uuid, text) to authenticated;

-- Daftar pengajuan kini memuat keterangan penerusan (bentuk hasil berubah, jadi fungsinya dibuat ulang).
drop function public.meeting_request_list();

create function public.meeting_request_list()
returns table (
  id uuid, org_node_id uuid, node_name text, unit_ids uuid[], unit_names text, title text, purpose text, preferred_at timestamptz,
  status text, requested_by uuid, requester_name text, decision_note text, meeting_id uuid, created_at timestamptz, is_mine boolean,
  forwarded_at timestamptz, forwarder_name text, forwarded_note text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_processor boolean := public.meeting_request_processor();
begin
  if not public.is_session_valid() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  return query
    select r.id, r.org_node_id, n.name, r.unit_ids,
           (select string_agg(u.name, ', ' order by u.name) from public.org_nodes u where u.id = any (r.unit_ids)),
           r.title, r.purpose, r.preferred_at, r.status, r.requested_by, p.full_name, r.decision_note, r.meeting_id, r.created_at,
           r.requested_by = (select auth.uid()), r.forwarded_at, f.full_name, r.forwarded_note
      from public.meeting_requests r
      join public.org_nodes n on n.id = r.org_node_id
      join public.profiles p on p.id = r.requested_by
      left join public.profiles f on f.id = r.forwarded_by
     where v_processor or r.requested_by = (select auth.uid())
     order by (r.status = 'diajukan') desc, r.created_at desc
     limit 100;
end;
$$;

revoke all on function public.meeting_request_list() from public, anon;
grant execute on function public.meeting_request_list() to authenticated;

commit;

-- =====================================================================
-- ROLLBACK (manual): drop function public.meeting_request_forward(uuid, text), public.meeting_request_list(); jalankan ulang
--   meeting_request_list dari 20270203000000; alter table public.meeting_requests drop column forwarded_by, drop column forwarded_at, drop column forwarded_note;
-- =====================================================================
