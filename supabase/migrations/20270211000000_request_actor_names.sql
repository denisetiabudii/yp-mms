-- =====================================================================
-- Siapa yang memproses pengajuan rapat terlihat (2026-12-15). Menolak dan menjadwalkan sudah menyimpan pelakunya (decided_by), tetapi daftar pengajuan
-- tidak menampilkannya, dan notifikasi ke pengaju tidak menyebut namanya. Kini daftar memuat nama pemroses dan waktunya, dan notifikasi menyebut siapa yang
-- menolak, menjadwalkan, atau meneruskan. Pembatalan dilakukan pengaju sendiri (nama pengaju sudah tampil).
-- Prasyarat: 20270205000000.
-- =====================================================================

begin;

-- Bentuk hasil berubah (kolom baru), jadi fungsinya dibuat ulang.
drop function public.meeting_request_list();

create function public.meeting_request_list()
returns table (
  id uuid, org_node_id uuid, node_name text, unit_ids uuid[], unit_names text, title text, purpose text, preferred_at timestamptz,
  status text, requested_by uuid, requester_name text, decision_note text, meeting_id uuid, created_at timestamptz, is_mine boolean,
  forwarded_at timestamptz, forwarder_name text, forwarded_note text,
  decided_at timestamptz, decider_name text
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
           r.requested_by = (select auth.uid()), r.forwarded_at, f.full_name, r.forwarded_note,
           r.decided_at, d.full_name
      from public.meeting_requests r
      join public.org_nodes n on n.id = r.org_node_id
      join public.profiles p on p.id = r.requested_by
      left join public.profiles f on f.id = r.forwarded_by
      left join public.profiles d on d.id = r.decided_by
     where v_processor or r.requested_by = (select auth.uid())
     order by (r.status = 'diajukan') desc, r.created_at desc
     limit 100;
end;
$$;

revoke all on function public.meeting_request_list() from public, anon;
grant execute on function public.meeting_request_list() to authenticated;

create or replace function public.meeting_request_decide(p_id uuid, p_status text, p_note text, p_meeting uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r      public.meeting_requests%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.meeting_request_processor() then
    raise exception 'Hanya tingkat grup yang dapat memutuskan pengajuan ini.' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('dijadwalkan', 'ditolak') then
    raise exception 'Keputusan tidak dikenal.' using errcode = '22023';
  end if;

  select * into r from public.meeting_requests x where x.id = p_id for update;
  if not found or r.status <> 'diajukan' then
    raise exception 'Pengajuan ini sudah diputuskan atau tidak ada.' using errcode = 'P0002';
  end if;

  if p_status = 'ditolak' then
    if v_note is null or char_length(v_note) < 5 or char_length(v_note) > 1000 then
      raise exception 'Alasan penolakan minimal 5 karakter.' using errcode = '22023';
    end if;
  elsif not exists (
    select 1 from public.meetings m
     where m.id = p_meeting and m.org_node_id = public.meeting_group_node() and m.created_by = (select auth.uid())
  ) then
    raise exception 'Pengajuan hanya dapat ditandai dijadwalkan dengan rapat tingkat grup yang Anda buat.' using errcode = '22023';
  end if;

  update public.meeting_requests x
     set status = p_status, decided_by = (select auth.uid()), decided_at = now(), decision_note = left(v_note, 1000),
         meeting_id = case when p_status = 'dijadwalkan' then p_meeting end
   where x.id = p_id;

  perform public.notify_links(
    array[r.requested_by],
    case when p_status = 'dijadwalkan' then 'Pengajuan rapat dijadwalkan' else 'Pengajuan rapat ditolak' end,
    'Pengajuan rapat "' || r.title || '" ' || case when p_status = 'dijadwalkan' then 'sudah dijadwalkan oleh ' || (select p.full_name from public.profiles p where p.id = (select auth.uid())) || ' (tingkat grup).' else 'ditolak oleh ' || (select p.full_name from public.profiles p where p.id = (select auth.uid())) || ': ' || v_note end,
    case when p_status = 'dijadwalkan'
      then jsonb_build_array(jsonb_build_object('label', 'Lihat rapat', 'href', '/meetings/' || p_meeting::text))
      else jsonb_build_array(jsonb_build_object('label', 'Lihat pengajuan', 'href', '/pengajuan-rapat')) end
  );
  perform set_config('yp.audit_entity', p_id::text, true);
  perform public.write_audit(case when p_status = 'dijadwalkan' then 'Jadwalkan pengajuan rapat' else 'Tolak pengajuan rapat' end, 'Rapat', r.title,
    case when p_status = 'dijadwalkan' then 'Pengajuan rapat lintas unit dijadwalkan.' else 'Pengajuan rapat lintas unit ditolak.' end);
end;
$$;

create or replace function public.meeting_request_forward(p_id uuid, p_note text)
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
    'Pengajuan rapat "' || r.title || '" diteruskan oleh ' || v_from || ' kepada yang berwenang untuk dijadwalkan.',
    jsonb_build_array(jsonb_build_object('label', 'Lihat pengajuan', 'href', '/pengajuan-rapat')));
  perform set_config('yp.audit_entity', p_id::text, true);
  perform public.write_audit('Teruskan pengajuan rapat', 'Rapat', r.title, 'Pengajuan rapat diteruskan kepada pembuat rapat tingkat grup.');
end;
$$;

commit;

-- =====================================================================
-- ROLLBACK (manual): drop function public.meeting_request_list(); jalankan ulang meeting_request_list, meeting_request_decide, dan meeting_request_forward
--   dari 20270205000000 dan 20270203000000.
-- =====================================================================
