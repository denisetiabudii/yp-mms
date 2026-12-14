-- =====================================================================
-- Pengajuan rapat lintas unit (2026-12-14). Rapat unit tetap dibuat sendiri oleh unitnya. Rapat yang melibatkan unit lain
-- DIAJUKAN oleh pengelola unit, lalu diatur (dijadwalkan atau ditolak) oleh tingkat grup.
--  * Pengaju: yang berwenang membuat rapat pada node penyelenggaranya (bukan grup).
--  * Pemroses: CEO dan yang berwenang membuat rapat tingkat grup. Hanya yang terakhir dapat menjadwalkan.
-- Prasyarat: 20270117000000 (can_create_meeting_at), 20270125000000 (notify_links).
-- =====================================================================

begin;

create table public.meeting_requests (
  id            uuid primary key default gen_random_uuid(),
  org_node_id   uuid not null references public.org_nodes (id) on delete restrict,
  unit_ids      uuid[] not null check (cardinality(unit_ids) between 1 and 10),
  title         text not null check (char_length(title) between 3 and 200),
  purpose       text not null check (char_length(purpose) between 5 and 2000),
  preferred_at  timestamptz,
  status        text not null default 'diajukan' check (status in ('diajukan', 'dijadwalkan', 'ditolak', 'dibatalkan')),
  requested_by  uuid not null references public.profiles (id) on delete cascade,
  decided_by    uuid references public.profiles (id) on delete set null,
  decision_note text check (decision_note is null or char_length(decision_note) <= 1000),
  meeting_id    uuid references public.meetings (id) on delete set null,
  created_at    timestamptz not null default now(),
  decided_at    timestamptz
);

create index meeting_requests_requester on public.meeting_requests (requested_by, created_at desc);
create index meeting_requests_status on public.meeting_requests (status, created_at desc);

alter table public.meeting_requests enable row level security;
-- Tanpa kebijakan dan tanpa hak: hanya lewat fungsi di bawah.
revoke all on public.meeting_requests from public, anon, authenticated;

create function public.meeting_group_node()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$ select n.id from public.org_nodes n where n.kind = 'grup' and n.is_active order by n.sort_order, n.name limit 1; $$;

revoke all on function public.meeting_group_node() from public, anon, authenticated;

create function public.meeting_request_processor()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.is_session_valid() and (public.my_role() = 'ceo' or public.can_create_meeting_at(public.meeting_group_node())), false);
$$;

revoke all on function public.meeting_request_processor() from public, anon;
grant execute on function public.meeting_request_processor() to authenticated;

create function public.meeting_request_create(p_node uuid, p_units uuid[], p_title text, p_purpose text, p_preferred timestamptz)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind    text;
  v_name    text;
  v_own     uuid;
  v_units   uuid[];
  v_names   text;
  v_title   text := btrim(coalesce(p_title, ''));
  v_purpose text := btrim(coalesce(p_purpose, ''));
  v_id      uuid;
begin
  select n.kind, n.name into v_kind, v_name from public.org_nodes n where n.id = p_node and n.is_active;
  if v_kind is null or v_kind = 'grup' or not public.can_create_meeting_at(p_node) then
    raise exception 'Anda tidak berwenang mengajukan rapat atas nama unit ini.' using errcode = '42501';
  end if;

  -- Unit induk dari node pengaju (node itu sendiri bila ia sebuah unit).
  with recursive up as (
    select n.id, n.parent_id, n.kind from public.org_nodes n where n.id = p_node
    union all
    select n.id, n.parent_id, n.kind from public.org_nodes n join up on n.id = up.parent_id
  )
  select u.id into v_own from up u where u.kind = 'unit' limit 1;

  select coalesce(array_agg(x.id), '{}'), string_agg(x.name, ', ' order by x.name) into v_units, v_names
    from (select distinct n.id, n.name from public.org_nodes n where n.id = any (coalesce(p_units, '{}')) and n.kind = 'unit' and n.is_active and n.id is distinct from v_own) x;

  if cardinality(v_units) < 1 or cardinality(v_units) > 10 or cardinality(v_units) <> (select count(distinct u) from unnest(coalesce(p_units, '{}')) u) then
    raise exception 'Pilih 1 sampai 10 unit lain yang aktif.' using errcode = '22023';
  end if;
  if char_length(v_title) < 3 or char_length(v_title) > 200 then
    raise exception 'Judul rapat harus 3-200 karakter.' using errcode = '22023';
  end if;
  if char_length(v_purpose) < 5 or char_length(v_purpose) > 2000 then
    raise exception 'Alasan atau tujuan rapat harus 5-2000 karakter.' using errcode = '22023';
  end if;
  if p_preferred is not null and p_preferred < now() then
    raise exception 'Waktu yang diusulkan sudah lewat.' using errcode = '22023';
  end if;
  if (select count(*) from public.meeting_requests r where r.requested_by = (select auth.uid()) and r.status = 'diajukan') >= 10 then
    raise exception 'Masih ada 10 pengajuan Anda yang menunggu. Tunggu keputusannya atau batalkan salah satu.' using errcode = '22023';
  end if;

  insert into public.meeting_requests (org_node_id, unit_ids, title, purpose, preferred_at, requested_by)
  values (p_node, v_units, v_title, v_purpose, p_preferred, (select auth.uid()))
  returning id into v_id;

  perform public.notify_links(
    array(
      select p.id from public.profiles p
       where p.is_active
         and (p.role = 'ceo'
              or (p.role in ('direktur_unit', 'manager', 'kepala_divisi')
                  and exists (select 1 from public.user_assignments a where a.user_id = p.id and a.org_node_id = public.meeting_group_node())))
    ),
    'Pengajuan rapat lintas unit',
    v_name || ' mengajukan rapat "' || v_title || '" bersama ' || v_names || '.',
    jsonb_build_array(jsonb_build_object('label', 'Tinjau pengajuan', 'href', '/pengajuan-rapat'))
  );
  perform set_config('yp.audit_entity', v_id::text, true);
  perform public.write_audit('Ajukan rapat lintas unit', 'Rapat', v_title, v_name || ' mengajukan rapat bersama ' || v_names || '.');

  return v_id;
end;
$$;

revoke all on function public.meeting_request_create(uuid, uuid[], text, text, timestamptz) from public, anon;
grant execute on function public.meeting_request_create(uuid, uuid[], text, text, timestamptz) to authenticated;

create function public.meeting_request_list()
returns table (
  id uuid, org_node_id uuid, node_name text, unit_ids uuid[], unit_names text, title text, purpose text, preferred_at timestamptz,
  status text, requested_by uuid, requester_name text, decision_note text, meeting_id uuid, created_at timestamptz, is_mine boolean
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
           r.requested_by = (select auth.uid())
      from public.meeting_requests r
      join public.org_nodes n on n.id = r.org_node_id
      join public.profiles p on p.id = r.requested_by
     where v_processor or r.requested_by = (select auth.uid())
     order by (r.status = 'diajukan') desc, r.created_at desc
     limit 100;
end;
$$;

revoke all on function public.meeting_request_list() from public, anon;
grant execute on function public.meeting_request_list() to authenticated;

create function public.meeting_request_decide(p_id uuid, p_status text, p_note text, p_meeting uuid)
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
    'Pengajuan rapat "' || r.title || '" ' || case when p_status = 'dijadwalkan' then 'sudah dijadwalkan oleh tingkat grup.' else 'ditolak: ' || v_note end,
    case when p_status = 'dijadwalkan'
      then jsonb_build_array(jsonb_build_object('label', 'Lihat rapat', 'href', '/meetings/' || p_meeting::text))
      else jsonb_build_array(jsonb_build_object('label', 'Lihat pengajuan', 'href', '/pengajuan-rapat')) end
  );
  perform set_config('yp.audit_entity', p_id::text, true);
  perform public.write_audit(case when p_status = 'dijadwalkan' then 'Jadwalkan pengajuan rapat' else 'Tolak pengajuan rapat' end, 'Rapat', r.title,
    case when p_status = 'dijadwalkan' then 'Pengajuan rapat lintas unit dijadwalkan.' else 'Pengajuan rapat lintas unit ditolak.' end);
end;
$$;

revoke all on function public.meeting_request_decide(uuid, text, text, uuid) from public, anon;
grant execute on function public.meeting_request_decide(uuid, text, text, uuid) to authenticated;

create function public.meeting_request_cancel(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text;
begin
  if not public.is_session_valid() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  update public.meeting_requests x set status = 'dibatalkan', decided_at = now()
   where x.id = p_id and x.requested_by = (select auth.uid()) and x.status = 'diajukan'
  returning x.title into v_title;

  if v_title is null then
    raise exception 'Pengajuan tidak dapat dibatalkan.' using errcode = 'P0002';
  end if;

  perform set_config('yp.audit_entity', p_id::text, true);
  perform public.write_audit('Batalkan pengajuan rapat', 'Rapat', v_title, 'Pengaju membatalkan pengajuan rapat lintas unit.');
end;
$$;

revoke all on function public.meeting_request_cancel(uuid) from public, anon;
grant execute on function public.meeting_request_cancel(uuid) to authenticated;

commit;

-- =====================================================================
-- ROLLBACK (manual): drop function public.meeting_request_cancel(uuid), public.meeting_request_decide(uuid, text, text, uuid),
--   public.meeting_request_list(), public.meeting_request_create(uuid, uuid[], text, text, timestamptz),
--   public.meeting_request_processor(), public.meeting_group_node(); drop table public.meeting_requests;
-- =====================================================================
