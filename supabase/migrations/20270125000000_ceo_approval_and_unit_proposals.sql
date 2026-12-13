-- =====================================================================
-- Alur persetujuan lewat CEO (keputusan pemilik 2026-12-13):
--  * Semua permintaan persetujuan diputuskan CEO (atau wakil CEO). Direktur/Mudir dan wakil unit tidak lagi memutuskan.
--  * Direktur/Mudir dan wakil unit MENGUSULKAN tindakan untuk unitnya (bisa beberapa sekaligus). CEO memilih yang disetujui.
--    Yang disetujui diteruskan ke Super Admin untuk dilaksanakan (berlaku 7 hari).
--  * Notifikasi membawa judul dan tombol tujuan (satu per tindakan), dengan nama unit yang terdampak.
-- =====================================================================

begin;

alter table public.admin_approvals add column for_admins boolean not null default false;
alter table public.admin_approvals add column proposal jsonb;

alter table public.notifications add column title text check (title is null or char_length(title) between 1 and 200);
alter table public.notifications add column links jsonb not null default '[]'::jsonb check (jsonb_typeof(links) = 'array');

-- Notifikasi dengan judul dan tombol tujuan. Aturan penerima sama dengan notify_request (aktif, bukan pelaku).
create function public.notify_links(p_recipients uuid[], p_title text, p_message text, p_links jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (recipient_id, kind, entity_type, message, title, links)
  select distinct u, 'permintaan', 'akses', left(p_message, 2000), left(p_title, 200), coalesce(p_links, '[]'::jsonb)
    from unnest(coalesce(p_recipients, '{}')) as u
    join public.profiles p on p.id = u and p.is_active
   where u is distinct from (select auth.uid());
$$;

create function public.approval_unit_names(p_scope uuid[])
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when count(*) = 0 then 'Seluruh organisasi'
    when count(*) <= 2 then string_agg(n.name, ', ' order by n.name)
    else (array_agg(n.name order by n.name))[1] || ' dan ' || (count(*) - 1) || ' unit lain'
  end
  from public.org_nodes n where n.id = any (coalesce(p_scope, '{}'));
$$;

create function public.approval_title(p_prefix text, p_action text, p_scope uuid[])
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p_prefix || ': ' || upper(left(public.action_label(p_action), 1)) || substr(public.action_label(p_action), 2) || ' — ' || public.approval_unit_names(p_scope);
$$;

create function public.approval_link(p_id uuid, p_action text, p_scope uuid[])
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('label', left(upper(left(public.action_label(p_action), 1)) || substr(public.action_label(p_action), 2) || ' · ' || public.approval_unit_names(p_scope), 120),
                            'href', '/persetujuan-admin/' || p_id::text);
$$;

-- Siapa yang melaksanakan usulan yang disetujui: Super Admin Unit bila SEMUA unit terdampak punya Super Admin sendiri, selain itu Super Admin Grup.
create function public.approval_executors(p_scope uuid[])
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when cardinality(coalesce(p_scope, '{}')) > 0 and not exists (select 1 from unnest(p_scope) n where not public.node_has_scoped_admin(n)) then
      array(select p.id from public.profiles p join public.admin_scopes s on s.user_id = p.id
             where p.role = 'super_admin' and public.account_usable(p.id)
               and not exists (select 1 from unnest(p_scope) n where not public.org_within(n, s.org_node_id)))
    else
      array(select p.id from public.profiles p
             where p.role = 'super_admin' and public.account_usable(p.id) and not exists (select 1 from public.admin_scopes s where s.user_id = p.id))
  end;
$$;

revoke all on function public.notify_links(uuid[], text, text, jsonb), public.approval_unit_names(uuid[]), public.approval_title(text, text, uuid[]),
  public.approval_link(uuid, text, uuid[]), public.approval_executors(uuid[]) from public, anon, authenticated;

-- Penyetuju: hanya CEO atau wakil CEO. Tanpa keduanya, Super Admin Grup lain (empat mata) tetap berlaku seperti sebelumnya.
create or replace function public.admin_approver_eligible(p_user uuid, p_requester uuid, p_scope uuid[], p_ceo_only boolean, p_owner uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user is distinct from p_requester
     and public.account_usable(p_user)
     and case when p_owner is not null then p_user = p_owner else (
       exists (select 1 from public.profiles pr where pr.id = p_user and pr.role = 'ceo')
       or exists (select 1 from public.approval_delegates d where d.user_id = p_user)
       or (
         not exists (select 1 from public.profiles c where public.account_usable(c.id) and (c.role = 'ceo' or c.id in (select d.user_id from public.approval_delegates d)))
         and exists (select 1 from public.profiles pr where pr.id = p_user and pr.role = 'super_admin'
                      and not exists (select 1 from public.admin_scopes s where s.user_id = pr.id))
       )
     ) end;
$$;

create or replace function public.require_admin_approval(p_action text, p_args jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  d      record;
  v_id   uuid;
  v_who  text;
  v_uid  uuid := (select auth.uid());
begin
  select * into d from public.approval_descriptor(p_action, p_args);

  if p_action in ('hapus_akun', 'nonaktifkan_akun', 'aktifkan_akun', 'ubah_profil_akun') and public.account_is_fresh(d.target_user) then
    update public.admin_approvals set status = 'dipakai', used_at = now() where for_admins and status = 'disetujui' and action = p_action and args = d.args;
    perform public.write_audit('Tanpa persetujuan', 'Persetujuan', d.summary, 'Akun baru yang belum pernah ditugaskan.');
    return;
  end if;

  -- Penugasan/role yang sudah tertulis pada undangan yang baru saja disetujui.
  if p_action = 'ubah_penugasan' then
    update public.invite_tickets k set items_used = true
     where k.requested_by = v_uid and not k.items_used and k.created_at > now() - interval '10 minutes' and k.items = d.args -> 'items'
       and k.email = (select lower(u.email) from auth.users u where u.id = d.target_user);
    if found then return; end if;
  elsif p_action = 'ubah_role_akun' then
    update public.invite_tickets k set role_used = true
     where k.requested_by = v_uid and not k.role_used and k.created_at > now() - interval '10 minutes' and k.role = d.args ->> 'role'
       and k.email = (select lower(u.email) from auth.users u where u.id = d.target_user);
    if found then return; end if;
  end if;

  -- Permintaan sendiri, atau usulan unit yang sudah disetujui CEO untuk dilaksanakan Super Admin (wewenang cakupan diperiksa fungsi pemanggil).
  select a.id into v_id
    from public.admin_approvals a
   where a.action = p_action and a.args = d.args and (a.requested_by = v_uid or (a.for_admins and public.is_any_super_admin()))
     and a.status = 'disetujui' and a.expires_at > now()
   order by a.decided_at desc
   limit 1
   for update;

  if v_id is not null then
    update public.admin_approvals set status = 'dipakai', used_at = now() where id = v_id
      returning (select p.full_name from public.profiles p where p.id = approver) into v_who;
    perform public.write_audit('Gunakan persetujuan', 'Persetujuan', d.summary, 'Persetujuan ' || coalesce(v_who, 'pihak berwenang') || ' dipakai.');
    return;
  end if;

  if public.admin_grant_covers(v_uid, public.approval_category(p_action, d.args, d.target_user), d.scope_nodes) then
    perform public.write_audit('Gunakan izin', 'Persetujuan', d.summary, 'Dijalankan dengan izin dari CEO.');
    return;
  end if;

  -- Darurat: menunggu sudah 24 jam dan SAMPAI SEKARANG tetap tidak ada seorang pun yang dapat memutuskan.
  select a.id into v_id
    from public.admin_approvals a
   where a.action = p_action and a.args = d.args and a.requested_by = v_uid and a.status = 'menunggu'
     and a.emergency_at <= now() and a.emergency_at > now() - interval '48 hours' and public.is_super_admin()
     and not exists (select 1 from public.profiles p where public.admin_approver_eligible(p.id, v_uid, d.scope_nodes, d.ceo_only, public.approval_owner(p_action, d.args)))
   for update;

  if v_id is not null then
    update public.admin_approvals set status = 'dipakai', used_at = now() where id = v_id;
    perform public.write_audit('Jalur darurat', 'Persetujuan', d.summary, 'Dijalankan tanpa penyetuju setelah menunggu 24 jam (tidak ada CEO, wakil, atau Super Admin Grup lain).');
    return;
  end if;

  -- detail memuat tindakan dan argumen ASLI agar aplikasi dapat mengajukan permintaan yang tepat secara otomatis.
  raise exception 'Tindakan ini perlu persetujuan CEO. Permintaan diajukan otomatis atau dapat diajukan di halaman Persetujuan Administrasi.'
    using errcode = 'YP403', detail = jsonb_build_object('action', p_action, 'args', p_args)::text;
end;
$$;

create or replace function public.admin_request_approval(p_action text, p_args jsonb, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id     uuid;
  d        record;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_uid    uuid := (select auth.uid());
  v_owner  uuid;
  v_to     uuid[];
  v_emerg  timestamptz;
begin
  if not public.is_any_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if public.action_label(p_action) is null then
    raise exception 'Jenis tindakan tidak dikenal.' using errcode = '22023';
  end if;
  if char_length(v_reason) not between 5 and 300 then
    raise exception 'Alasan harus 5-300 karakter.' using errcode = '22023';
  end if;

  select * into d from public.approval_descriptor(p_action, p_args);

  if p_action = 'cabut_super_admin' and not exists (select 1 from public.profiles pr where pr.id = d.target_user and pr.role = 'super_admin') then
    raise exception 'Pencabutan hanya untuk akun Super Admin.' using errcode = '22023';
  end if;
  if d.target_user is not null and d.target_user = v_uid and p_action not in ('ubah_penugasan') then
    raise exception 'Anda tidak dapat mengajukan tindakan terhadap diri sendiri.' using errcode = '22023';
  end if;
  -- Super Admin Unit hanya untuk node dalam cakupannya.
  if not public.is_super_admin() and (cardinality(d.scope_nodes) = 0 or exists (select 1 from unnest(d.scope_nodes) n where n not in (select public.my_admin_nodes()))) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  -- Permintaan lama yang sudah lewat masanya tidak boleh menghalangi pengajuan ulang.
  delete from public.admin_approvals a
   where a.requested_by = v_uid and a.action = p_action and a.args = d.args and a.status = 'menunggu' and not a.for_admins
     and a.created_at <= now() - case when a.emergency_at is null then interval '24 hours' else interval '72 hours' end;

  v_owner := public.approval_owner(p_action, d.args);
  v_to := array(select pr.id from public.profiles pr where public.admin_approver_eligible(pr.id, v_uid, d.scope_nodes, d.ceo_only, v_owner));
  if cardinality(v_to) = 0 and v_owner is null and public.is_super_admin() then
    v_emerg := now() + interval '24 hours';
    d.summary := d.summary || ' [Jalur darurat: tidak ada penyetuju; dapat dijalankan mulai ' || to_char(v_emerg at time zone 'Asia/Jakarta', 'DD-MM-YYYY HH24:MI') || ' WIB]';
  end if;

  insert into public.admin_approvals (action, target_user, requested_by, reason, args, scope_nodes, ceo_only, summary, emergency_at)
  values (p_action, d.target_user, v_uid, v_reason, d.args, d.scope_nodes, d.ceo_only, d.summary, v_emerg)
  returning id into v_id;

  if v_emerg is null then
    perform public.notify_links(v_to, public.approval_title('Persetujuan diminta', p_action, d.scope_nodes),
      'Ada permintaan persetujuan yang menunggu keputusan Anda: ' || left(d.summary, 200), jsonb_build_array(public.approval_link(v_id, p_action, d.scope_nodes)));
  else
    perform public.notify_request(array(select pr.id from public.profiles pr where pr.role = 'direktur_unit' and public.account_usable(pr.id)),
      'Pemberitahuan darurat: Super Admin akan menjalankan tindakan tanpa penyetuju: ' || left(d.summary, 300));
  end if;

  perform public.write_audit('Ajukan persetujuan', 'Persetujuan', d.summary, 'Permintaan persetujuan diajukan.',
    jsonb_build_array(jsonb_build_object('field', 'Alasan', 'before', null, 'after', v_reason)));

  return v_id;
end;
$$;

-- ---------------------------------------------------------------- Usulan unit

-- Unit (beserta turunannya) tempat pemanggil boleh mengusulkan: cakupan Direktur/Mudir, atau unit tempat ia ditunjuk wakil.
create function public.unit_proposer_nodes(p_user uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select n from (
    select public.user_role_scope(p_user, array['direktur_unit']) as n
    union
    select o.id from public.approval_unit_delegates d join public.org_nodes o on public.org_within(o.id, d.org_node_id)
     where d.user_id = p_user and public.unit_approver_eligible(d.user_id, d.org_node_id)
  ) s
  where public.account_usable(p_user);
$$;

revoke all on function public.unit_proposer_nodes(uuid) from public, anon, authenticated;

create function public.unit_propose_nodes()
returns table (node_id uuid, path text)
language sql
stable
security definer
set search_path = ''
as $$
  with recursive up as (
    select n.id as leaf, n.parent_id, n.name::text as path from public.org_nodes n
     where n.is_active and public.is_session_valid() and n.id in (select public.unit_proposer_nodes((select auth.uid())))
    union all
    select up.leaf, p.parent_id, p.name || ' › ' || up.path from up join public.org_nodes p on p.id = up.parent_id
  )
  select up.leaf, up.path from up where up.parent_id is null order by up.path;
$$;

-- Jabatan yang boleh diusulkan di unit-unit itu (jabatan CEO tidak pernah).
create function public.unit_propose_positions()
returns table (node_id uuid, position_id uuid, position_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select np.org_node_id, np.position_id, po.name
    from public.node_positions np join public.positions po on po.id = np.position_id
   where public.is_session_valid() and np.app_role <> 'ceo' and np.org_node_id in (select public.unit_proposer_nodes((select auth.uid())))
   order by po.name;
$$;

-- Orang yang dapat diusulkan: bertugas di unit pengusul, atau belum punya penugasan. Super Admin, CEO, dan diri sendiri tidak pernah.
create function public.unit_propose_people()
returns table (user_id uuid, full_name text, is_active boolean, node_id uuid, position_id uuid, position_name text, only_here boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with mine as (select public.unit_proposer_nodes((select auth.uid())) as id)
  select p.id, p.full_name, p.is_active, ua.org_node_id, ua.position_id, po.name,
         ua.org_node_id is not null and not exists (select 1 from public.user_assignments x where x.user_id = p.id and x.org_node_id not in (select id from mine))
    from public.profiles p
    left join public.user_assignments ua on ua.user_id = p.id
    left join public.positions po on po.id = ua.position_id
   where public.is_session_valid() and exists (select 1 from mine)
     and p.archived_at is null and p.role not in ('super_admin', 'ceo') and p.id <> (select auth.uid())
     and (ua.user_id is null or ua.org_node_id in (select id from mine))
   order by p.full_name, po.name;
$$;

-- Penugasan akun setelah satu jabatan ditambah atau dilepas (dihitung dari keadaan saat ini).
create function public.proposal_items(p_user uuid, p_kind text, p_node uuid, p_position uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('org_node_id', x.n, 'position_id', x.p)), '[]'::jsonb)
    from (
      select ua.org_node_id as n, ua.position_id as p from public.user_assignments ua
       where ua.user_id = p_user and not (p_kind = 'lepas_jabatan' and ua.org_node_id = p_node and ua.position_id = p_position)
      union
      select p_node, p_position where p_kind = 'beri_jabatan'
    ) x;
$$;

revoke all on function public.proposal_items(uuid, text, uuid, uuid) from public, anon, authenticated;

create function public.unit_propose(p_items jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_mine   uuid[];
  x        record;
  d        record;
  v_action text;
  v_args   jsonb;
  v_sum    text;
  v_reason text;
  v_name   text;
  v_role   public.app_role;
  v_active boolean;
  v_node   text;
  v_pos    text;
  v_id     uuid;
  v_links  jsonb := '[]'::jsonb;
  v_units  uuid[] := '{}';
  v_count  integer := 0;
begin
  if not public.is_session_valid() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  v_mine := array(select public.unit_proposer_nodes(v_uid));
  if cardinality(v_mine) = 0 then
    raise exception 'Hanya Direktur/Mudir atau wakil pengusul unit yang dapat mengajukan usulan.' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 10 then
    raise exception 'Kirim 1 sampai 10 usulan sekaligus.' using errcode = '22023';
  end if;

  for x in
    select * from jsonb_to_recordset(p_items) as r(kind text, node uuid, "position" uuid, "user" uuid, email text, name text, reason text)
  loop
    v_reason := btrim(coalesce(x.reason, ''));
    if char_length(v_reason) not between 5 and 300 then
      raise exception 'Alasan harus 5-300 karakter.' using errcode = '22023';
    end if;
    if x.node is null or not x.node = any (v_mine) then
      raise exception 'Unit di luar wewenang Anda.' using errcode = '42501';
    end if;
    select n.name into v_node from public.org_nodes n where n.id = x.node and n.is_active;
    if v_node is null then
      raise exception 'Unit tidak ditemukan atau tidak aktif.' using errcode = '22023';
    end if;

    if x.kind in ('undang', 'beri_jabatan', 'lepas_jabatan') then
      select po.name into v_pos from public.node_positions np join public.positions po on po.id = np.position_id
       where np.org_node_id = x.node and np.position_id = x."position" and np.app_role <> 'ceo';
      if v_pos is null then
        raise exception 'Jabatan tidak tersedia di unit itu.' using errcode = '22023';
      end if;
    end if;

    if x.kind = 'undang' then
      v_name := btrim(coalesce(x.name, ''));
      if char_length(v_name) not between 2 and 100 or lower(btrim(coalesce(x.email, ''))) !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
        raise exception 'Nama atau email tidak valid.' using errcode = '22023';
      end if;
      if exists (select 1 from auth.users u where lower(u.email) = lower(btrim(x.email))) then
        raise exception 'Email itu sudah terdaftar.' using errcode = '22023';
      end if;
      v_action := 'undang_akun';
      v_args := jsonb_build_object('email', x.email, 'name', v_name, 'role', null, 'items', jsonb_build_array(jsonb_build_object('org_node_id', x.node, 'position_id', x."position")));
      v_sum := 'Undang ' || v_name || ' (' || lower(btrim(x.email)) || ') sebagai ' || v_pos || ' di ' || v_node;
    elsif x.kind in ('beri_jabatan', 'lepas_jabatan', 'nonaktifkan', 'aktifkan', 'hapus') then
      select p.full_name, p.role, p.is_active into v_name, v_role, v_active from public.profiles p where p.id = x."user" and p.archived_at is null;
      if v_name is null or x."user" = v_uid or v_role in ('super_admin', 'ceo') then
        raise exception 'Akun itu tidak dapat diusulkan.' using errcode = '22023';
      end if;
      if exists (select 1 from public.user_assignments ua where ua.user_id = x."user")
         and not exists (select 1 from public.user_assignments ua where ua.user_id = x."user" and ua.org_node_id = any (v_mine)) then
        raise exception 'Akun itu tidak bertugas di unit Anda.' using errcode = '42501';
      end if;

      if x.kind in ('beri_jabatan', 'lepas_jabatan') then
        if (x.kind = 'beri_jabatan') = exists (select 1 from public.user_assignments ua where ua.user_id = x."user" and ua.org_node_id = x.node and ua.position_id = x."position") then
          raise exception '%', case when x.kind = 'beri_jabatan' then v_name || ' sudah memegang jabatan itu.' else v_name || ' tidak memegang jabatan itu.' end using errcode = '22023';
        end if;
        v_action := 'ubah_penugasan';
        v_args := jsonb_build_object('user', x."user", 'items', public.proposal_items(x."user", x.kind, x.node, x."position"));
        v_sum := case when x.kind = 'beri_jabatan' then 'Beri jabatan ' || v_pos || ' di ' || v_node || ' kepada ' else 'Lepas jabatan ' || v_pos || ' di ' || v_node || ' dari ' end || v_name;
      else
        -- Status akun berlaku untuk seluruh organisasi: semua penugasannya harus di unit pengusul.
        if not exists (select 1 from public.user_assignments ua where ua.user_id = x."user")
           or exists (select 1 from public.user_assignments ua where ua.user_id = x."user" and not ua.org_node_id = any (v_mine)) then
          raise exception '% juga bertugas di luar unit Anda; status akunnya tidak dapat Anda usulkan.', v_name using errcode = '42501';
        end if;
        if (x.kind = 'nonaktifkan' and not v_active) or (x.kind = 'aktifkan' and v_active) then
          raise exception 'Status akun % sudah seperti itu.', v_name using errcode = '22023';
        end if;
        v_action := case x.kind when 'nonaktifkan' then 'nonaktifkan_akun' when 'aktifkan' then 'aktifkan_akun' else 'hapus_akun' end;
        v_args := jsonb_build_object('user', x."user");
        v_sum := case x.kind when 'nonaktifkan' then 'Nonaktifkan akun ' when 'aktifkan' then 'Aktifkan akun ' else 'Hapus akun ' end || v_name || ' (' || v_node || ')';
      end if;
    else
      raise exception 'Jenis usulan tidak dikenal.' using errcode = '22023';
    end if;

    select * into d from public.approval_descriptor(v_action, v_args);

    delete from public.admin_approvals a
     where a.requested_by = v_uid and a.action = v_action and a.args = d.args and a.status = 'menunggu' and a.created_at <= now() - interval '7 days';

    insert into public.admin_approvals (action, target_user, requested_by, reason, args, scope_nodes, ceo_only, summary, for_admins, proposal)
    values (v_action, d.target_user, v_uid, v_reason, d.args, array[x.node], true, v_sum, true,
            jsonb_build_object('kind', x.kind, 'node', x.node, 'position', x."position", 'user', x."user", 'name', btrim(coalesce(x.name, '')), 'email', lower(btrim(coalesce(x.email, '')))))
    returning id into v_id;

    v_links := v_links || public.approval_link(v_id, v_action, array[x.node]);
    v_units := v_units || x.node;
    v_count := v_count + 1;
    perform public.write_audit('Ajukan usulan', 'Persetujuan', v_sum, 'Usulan unit diajukan ke CEO.',
      jsonb_build_array(jsonb_build_object('field', 'Alasan', 'before', null, 'after', v_reason)));
  end loop;

  v_units := array(select distinct n from unnest(v_units) n);
  perform public.notify_links(
    array(select p.id from public.profiles p where public.admin_approver_eligible(p.id, v_uid, v_units, true)),
    v_count || ' usulan menunggu keputusan — ' || public.approval_unit_names(v_units),
    'Ada permintaan persetujuan yang menunggu keputusan Anda: ' || v_count || ' usulan dari ' || (select p.full_name from public.profiles p where p.id = v_uid) || '.',
    v_links);

  return v_count;
end;
$$;

-- ---------------------------------------------------------------- Keputusan

drop function public.admin_pending_approvals();
create function public.admin_pending_approvals()
returns table (id uuid, action text, action_label text, target_name text, requester_name text, reason text, created_at timestamptz, summary text, unit_names text, for_admins boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.action, public.action_label(a.action), coalesce(t.full_name, '—'), r.full_name, a.reason, a.created_at, a.summary,
         public.approval_unit_names(a.scope_nodes), a.for_admins
    from public.admin_approvals a
    left join public.profiles t on t.id = a.target_user
    left join public.profiles r on r.id = a.requested_by
   where a.status = 'menunggu' and a.created_at > now() - case when a.for_admins then interval '7 days' else interval '24 hours' end
     and public.is_session_valid()
     and public.admin_approver_eligible((select auth.uid()), a.requested_by, a.scope_nodes, a.ceo_only, public.approval_owner(a.action, a.args))
   order by a.created_at;
$$;

create function public.approval_decide_one(p_id uuid, p_approve boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a public.admin_approvals;
begin
  select * into v_a from public.admin_approvals a where a.id = p_id for update;

  if v_a.id is null or v_a.status <> 'menunggu' or v_a.created_at <= now() - (case when v_a.for_admins then interval '7 days' else interval '24 hours' end) then
    raise exception 'Permintaan tidak ditemukan atau sudah diputuskan.' using errcode = 'P0002';
  end if;
  if not public.is_session_valid()
     or not public.admin_approver_eligible((select auth.uid()), v_a.requested_by, v_a.scope_nodes, v_a.ceo_only, public.approval_owner(v_a.action, v_a.args)) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.admin_reauth r where r.user_id = (select auth.uid()) and r.at > now() - interval '5 minutes') then
    raise exception 'Verifikasi kata sandi Anda diperlukan.' using errcode = 'YP401';
  end if;

  update public.admin_approvals
     set status = case when p_approve then 'disetujui' else 'ditolak' end, approver = (select auth.uid()), decided_at = now(),
         expires_at = case when p_approve then now() + case when v_a.for_admins then interval '7 days' else interval '30 minutes' end end
   where id = p_id;

  perform public.notify_links(array[v_a.requested_by],
    public.approval_title(case when p_approve then 'Disetujui' else 'Ditolak' end, v_a.action, v_a.scope_nodes),
    case when not p_approve then 'Permintaan persetujuan ditolak: '
         when v_a.for_admins then 'Permintaan persetujuan disetujui dan diteruskan ke Super Admin: '
         else 'Permintaan persetujuan disetujui (berlaku 30 menit): ' end || left(v_a.summary, 200),
    jsonb_build_array(public.approval_link(v_a.id, v_a.action, v_a.scope_nodes)));

  if p_approve and v_a.for_admins then
    perform public.notify_links(public.approval_executors(v_a.scope_nodes),
      public.approval_title('Laksanakan', v_a.action, v_a.scope_nodes),
      'Permintaan persetujuan disetujui CEO dan menunggu Anda laksanakan (7 hari): ' || left(v_a.summary, 200),
      jsonb_build_array(public.approval_link(v_a.id, v_a.action, v_a.scope_nodes)));
  end if;

  perform public.write_audit(case when p_approve then 'Setujui' else 'Tolak' end, 'Persetujuan', v_a.summary,
    'Permintaan ' || case when p_approve then 'disetujui.' else 'ditolak.' end);
end;
$$;

revoke all on function public.approval_decide_one(uuid, boolean) from public, anon, authenticated;

create or replace function public.admin_decide_approval(p_id uuid, p_approve boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.approval_decide_one(p_id, p_approve);
  delete from public.admin_reauth where user_id = (select auth.uid()); -- sekali pakai
end;
$$;

-- Memutuskan beberapa permintaan sekaligus dengan satu verifikasi kata sandi. Semua atau tidak sama sekali.
create function public.admin_decide_approvals(p_ids uuid[], p_approve boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id    uuid;
  v_count integer := 0;
begin
  if p_ids is null or cardinality(p_ids) not between 1 and 50 then
    raise exception 'Pilih 1 sampai 50 permintaan.' using errcode = '22023';
  end if;
  for v_id in select distinct x from unnest(p_ids) x loop
    perform public.approval_decide_one(v_id, p_approve);
    v_count := v_count + 1;
  end loop;
  delete from public.admin_reauth where user_id = (select auth.uid());
  return v_count;
end;
$$;

-- ---------------------------------------------------------------- Rincian dan pelaksanaan

create function public.admin_approval_detail(p_id uuid)
returns table (id uuid, action text, action_label text, summary text, reason text, requester_name text, created_at timestamptz, status text,
               decided_at timestamptz, expires_at timestamptz, approver_name text, unit_names text, for_admins boolean, can_decide boolean, can_execute boolean, kind text)
language sql
stable
security definer
set search_path = ''
as $$
  with x as (
    select a.*,
           a.status = 'menunggu' and a.created_at > now() - case when a.for_admins then interval '7 days' else interval '24 hours' end
             and public.admin_approver_eligible((select auth.uid()), a.requested_by, a.scope_nodes, a.ceo_only, public.approval_owner(a.action, a.args)) as decidable,
           a.for_admins and a.status in ('disetujui', 'dipakai') and (select auth.uid()) = any (public.approval_executors(a.scope_nodes)) as executor
      from public.admin_approvals a
     where a.id = p_id and public.is_session_valid()
  )
  select x.id, x.action, public.action_label(x.action), x.summary, x.reason, r.full_name, x.created_at,
         case when x.status = 'disetujui' and x.expires_at <= now() then 'kedaluwarsa'
              when x.status = 'menunggu' and x.created_at <= now() - case when x.for_admins then interval '7 days' else interval '24 hours' end then 'kedaluwarsa'
              else x.status end,
         x.decided_at, x.expires_at, ap.full_name, public.approval_unit_names(x.scope_nodes), x.for_admins,
         x.decidable, x.executor and x.status = 'disetujui' and x.expires_at > now(), x.proposal ->> 'kind'
    from x
    left join public.profiles r on r.id = x.requested_by
    left join public.profiles ap on ap.id = x.approver
   where x.decidable or x.executor or x.requested_by = (select auth.uid()) or x.approver = (select auth.uid());
$$;

-- Usulan yang disetujui CEO dan menunggu dilaksanakan oleh pemanggil.
create function public.admin_execution_queue()
returns table (id uuid, action text, action_label text, summary text, requester_name text, approver_name text, expires_at timestamptz, unit_names text)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.action, public.action_label(a.action), a.summary, r.full_name, ap.full_name, a.expires_at, public.approval_unit_names(a.scope_nodes)
    from public.admin_approvals a
    left join public.profiles r on r.id = a.requested_by
    left join public.profiles ap on ap.id = a.approver
   where a.for_admins and a.status = 'disetujui' and a.expires_at > now() and public.is_session_valid()
     and (select auth.uid()) = any (public.approval_executors(a.scope_nodes))
   order by a.expires_at;
$$;

-- Dipanggil sebelum melaksanakan: mengembalikan isi usulan; penugasan dihitung ulang dari keadaan sekarang.
create function public.admin_prepare_execution(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a     public.admin_approvals;
  v_items jsonb;
  v_args  jsonb;
  v_user  uuid;
begin
  select * into v_a from public.admin_approvals a where a.id = p_id for update;
  if v_a.id is null or not v_a.for_admins or v_a.status <> 'disetujui' or v_a.expires_at <= now() then
    raise exception 'Usulan tidak ditemukan, sudah dilaksanakan, atau kedaluwarsa.' using errcode = 'P0002';
  end if;
  if not public.is_session_valid() or not (select auth.uid()) = any (public.approval_executors(v_a.scope_nodes)) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  v_user := nullif(v_a.proposal ->> 'user', '')::uuid;
  if v_a.action = 'ubah_penugasan' then
    v_items := public.proposal_items(v_user, v_a.proposal ->> 'kind', (v_a.proposal ->> 'node')::uuid, (v_a.proposal ->> 'position')::uuid);
    select d.args into v_args from public.approval_descriptor('ubah_penugasan', jsonb_build_object('user', v_user, 'items', v_items)) d;
    update public.admin_approvals set args = v_args where id = p_id;
  elsif v_a.action = 'undang_akun' then
    v_items := jsonb_build_array(jsonb_build_object('org_node_id', v_a.proposal ->> 'node', 'position_id', v_a.proposal ->> 'position'));
  end if;

  return v_a.proposal || jsonb_build_object('action', v_a.action, 'items', coalesce(v_items, '[]'::jsonb));
end;
$$;

-- Menandai selesai bila perubahannya ternyata sudah berlaku (tidak ada lagi yang perlu dijalankan).
create function public.admin_close_execution(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a public.admin_approvals;
begin
  select * into v_a from public.admin_approvals a where a.id = p_id for update;
  if v_a.id is null or not v_a.for_admins or not public.is_session_valid() or not (select auth.uid()) = any (public.approval_executors(v_a.scope_nodes)) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if v_a.status = 'disetujui' then
    update public.admin_approvals set status = 'dipakai', used_at = now() where id = p_id;
    perform public.write_audit('Tutup usulan', 'Persetujuan', v_a.summary, 'Ditandai selesai oleh pelaksana.');
  end if;
end;
$$;

revoke all on function public.unit_propose_nodes(), public.unit_propose_positions(), public.unit_propose_people(), public.unit_propose(jsonb),
  public.admin_pending_approvals(), public.admin_decide_approvals(uuid[], boolean), public.admin_approval_detail(uuid), public.admin_execution_queue(),
  public.admin_prepare_execution(uuid), public.admin_close_execution(uuid) from public, anon;
grant execute on function public.unit_propose_nodes(), public.unit_propose_positions(), public.unit_propose_people(), public.unit_propose(jsonb),
  public.admin_pending_approvals(), public.admin_decide_approvals(uuid[], boolean), public.admin_approval_detail(uuid), public.admin_execution_queue(),
  public.admin_prepare_execution(uuid), public.admin_close_execution(uuid) to authenticated;

create or replace function public.admin_set_unit_approver(p_unit uuid, p_user uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_unit text;
  v_name text;
begin
  if not public.is_session_valid() or p_unit is null or not exists (select 1 from public.unit_approver_units() u where u.unit_id = p_unit) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select n.name into v_unit from public.org_nodes n where n.id = p_unit;
  select pr.full_name into v_name from public.profiles pr where pr.id = p_user;

  if p_on is null then
    raise exception 'Data tidak valid.' using errcode = '22023';
  end if;
  if p_user is null or p_user = v_uid or v_name is null then
    raise exception 'Pengguna tidak valid.' using errcode = '22023';
  end if;

  if p_on then
    if not public.unit_approver_eligible(p_user, p_unit) then
      raise exception 'Wakil pengusul harus pengguna aktif berole Direktur/Mudir, Manager, atau Kepala Divisi yang bertugas di unit ini atau di bawahnya.' using errcode = '22023';
    end if;

    insert into public.approval_unit_delegates (user_id, org_node_id, designated_by) values (p_user, p_unit, v_uid)
    on conflict (user_id, org_node_id) do nothing;
  else
    delete from public.approval_unit_delegates where user_id = p_user and org_node_id = p_unit;
  end if;

  if found then
    perform set_config('yp.audit_entity', p_user::text, true);
    perform public.write_audit(case when p_on then 'Tunjuk pengusul unit' else 'Cabut pengusul unit' end, 'Persetujuan', v_name,
      case when p_on then 'Ditunjuk sebagai wakil pengusul perubahan di ' else 'Penunjukan wakil pengusul perubahan dicabut di ' end || v_unit || '.');
    if p_on then
      perform public.notify_links(array[p_user], 'Anda wakil pengusul — ' || v_unit,
        'Anda ditunjuk sebagai wakil pengusul perubahan administrasi di ' || v_unit || '.',
        jsonb_build_array(jsonb_build_object('label', 'Ajukan usulan · ' || v_unit, 'href', '/persetujuan-admin?tab=usulan')));
    else
      perform public.notify_request(array[p_user], 'Penunjukan Anda sebagai wakil pengusul di ' || v_unit || ' dicabut.');
    end if;
  end if;
end;
$$;

commit;

-- =====================================================================
-- ROLLBACK (manual): jalankan ulang admin_approver_eligible, require_admin_approval, admin_request_approval, admin_pending_approvals (drop dulu) dan
--   admin_decide_approval dari 20270123000000, admin_set_unit_approver dari 20270120000000; lalu begin; drop function public.admin_close_execution(uuid),
--   public.admin_prepare_execution(uuid), public.admin_execution_queue(), public.admin_approval_detail(uuid), public.admin_decide_approvals(uuid[], boolean),
--   public.approval_decide_one(uuid, boolean), public.unit_propose(jsonb), public.proposal_items(uuid, text, uuid, uuid), public.unit_propose_people(),
--   public.unit_propose_positions(), public.unit_propose_nodes(), public.unit_proposer_nodes(uuid), public.approval_executors(uuid[]),
--   public.approval_link(uuid, text, uuid[]), public.approval_title(text, text, uuid[]), public.approval_unit_names(uuid[]),
--   public.notify_links(uuid[], text, text, jsonb); alter table public.notifications drop column links, drop column title;
--   alter table public.admin_approvals drop column proposal, drop column for_admins; commit;
-- =====================================================================
