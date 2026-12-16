-- Wakil CEO ikut memproses pengajuan rapat lintas unit (2026-12-16).
-- CEO tidak membuat rapat; ia menolak atau meneruskan pengajuan. Wakil CEO (approval_delegates) bertindak atas nama CEO
-- untuk persetujuan, jadi sekarang juga: (1) diberi tahu saat ada pengajuan lintas unit, (2) dapat melihat daftar pengajuan
-- yang masuk dan menolaknya, (3) dapat meneruskannya kepada pembuat rapat tingkat grup. Menjadwalkan tetap hanya bagi yang
-- boleh membuat rapat tingkat grup. Tanpa tabel atau kolom baru; hanya mengganti tiga fungsi.
--
-- Prasyarat: 20270211000000 (request_actor_names).

create or replace function public.meeting_request_processor()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.is_session_valid() and (public.my_role() = 'ceo' or exists (select 1 from public.approval_delegates d where d.user_id = (select auth.uid())) or public.can_create_meeting_at(public.meeting_group_node())), false);
$$;

create or replace function public.meeting_request_create(p_node uuid, p_units uuid[], p_title text, p_purpose text, p_preferred timestamptz)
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
         and (p.role = 'ceo' or p.id in (select d.user_id from public.approval_delegates d)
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
  if not (public.meeting_request_processor() and (public.my_role() = 'ceo' or exists (select 1 from public.approval_delegates d where d.user_id = (select auth.uid())))) then
    raise exception 'Hanya CEO atau wakil CEO yang meneruskan pengajuan.' using errcode = '42501';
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
