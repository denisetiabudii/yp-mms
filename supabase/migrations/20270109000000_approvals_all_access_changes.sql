-- =====================================================================
-- Persetujuan untuk SEMUA perubahan hak akses oleh Super Admin (keputusan pemilik 2026-12-12): supaya Super Admin tidak terlalu kuat, setiap
-- tindakan yang mengubah hak akses wajib disetujui pihak berwenang lebih dulu. Cakupan: penugasan (jabatan), aktivasi/nonaktif/hapus akun, role akun,
-- jabatan per node, penyelarasan role, penunjukan dan pencabutan Super Admin, kedalaman Super Admin, penugasan Auditor, izin akses rapat dan
-- penanggung jawab rapat oleh Super Admin.
-- Penyetuju menurut KEWENANGAN, bukan selalu CEO: untuk perubahan di dalam sebuah unit, Direktur/Mudir unit itu; untuk tingkat grup, terhadap Super Admin, dan
-- tindakan lintas unit, CEO atau wakil yang ditunjuk CEO (approval_delegates). Bila tidak ada CEO atau wakil aktif, Super Admin Grup lain (bukan pemohon).
-- Persetujuan terikat pada tindakan dan ISI perubahannya (args), pemohon, 30 menit, sekali pakai. Penyetuju memverifikasi kata sandinya sendiri (M61).
-- =====================================================================

begin;

alter table public.admin_approvals alter column target_user drop not null;
alter table public.admin_approvals
  add column args        jsonb   not null default '{}'::jsonb,
  add column scope_nodes uuid[]  not null default '{}',
  add column ceo_only    boolean not null default true,
  add column summary     text    not null default '';

update public.admin_approvals set args = jsonb_build_object('user', target_user) where target_user is not null;

alter table public.admin_approvals drop constraint admin_approvals_action_check;
alter table public.admin_approvals add constraint admin_approvals_action_check check (action in (
  'cabut_super_admin', 'nonaktifkan_akun', 'aktifkan_akun', 'hapus_akun', 'ubah_cakupan_admin', 'tunjuk_admin', 'ubah_penugasan', 'ubah_role_akun',
  'ubah_jabatan_node', 'selaraskan_role', 'ubah_kedalaman_admin', 'atur_auditor', 'akses_rapat_admin', 'penanggung_jawab_rapat'));

drop index public.admin_approvals_one_pending;
create unique index admin_approvals_one_pending on public.admin_approvals (requested_by, action, args) where status = 'menunggu';

create table public.approval_delegates (
  user_id      uuid primary key references public.profiles (id) on delete cascade,
  delegated_by uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now()
);

alter table public.approval_delegates enable row level security;
revoke all on public.approval_delegates from public, anon, authenticated;

create or replace function public.action_label(p_action text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_action
           when 'cabut_super_admin' then 'mencabut Super Admin'
           when 'nonaktifkan_akun' then 'menonaktifkan akun'
           when 'aktifkan_akun' then 'mengaktifkan akun'
           when 'hapus_akun' then 'menghapus akun'
           when 'ubah_cakupan_admin' then 'mengubah cakupan Super Admin'
           when 'tunjuk_admin' then 'menunjuk Super Admin'
           when 'ubah_penugasan' then 'mengubah penugasan'
           when 'ubah_role_akun' then 'mengubah role akun'
           when 'ubah_jabatan_node' then 'mengubah jabatan di sebuah unit'
           when 'selaraskan_role' then 'menyelaraskan role akun dengan jabatan'
           when 'ubah_kedalaman_admin' then 'mengubah kedalaman Super Admin unit'
           when 'atur_auditor' then 'mengatur penugasan Auditor'
           when 'akses_rapat_admin' then 'memberi izin akses rapat'
           when 'penanggung_jawab_rapat' then 'menetapkan penanggung jawab rapat'
         end;
$$;

-- Menguraikan sebuah tindakan: bentuk baku argumen (untuk pencocokan), node yang terdampak (menentukan penyetuju), dan ringkasan untuk penyetuju.
create function public.approval_descriptor(p_action text, p_args jsonb)
returns table (target_user uuid, args jsonb, scope_nodes uuid[], ceo_only boolean, summary text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user   uuid := nullif(p_args ->> 'user', '')::uuid;
  v_node   uuid := nullif(p_args ->> 'node', '')::uuid;
  v_items  jsonb;
  v_scope  uuid[] := '{}';
  v_name   text;
  v_is_sa  boolean := false;
  v_ceo    boolean := false;
  v_args   jsonb := p_args;
  v_sum    text;
begin
  if v_user is not null then
    select pr.full_name, (pr.role = 'super_admin') into v_name, v_is_sa from public.profiles pr where pr.id = v_user;
  end if;

  v_sum := initcap(public.action_label(p_action)) || coalesce(' ' || v_name, '');

  case p_action
    when 'ubah_penugasan' then
      select coalesce(jsonb_agg(jsonb_build_object('n', x.org_node_id, 'p', x.position_id) order by x.org_node_id, x.position_id), '[]'::jsonb)
        into v_items from jsonb_to_recordset(coalesce(p_args -> 'items', '[]'::jsonb)) as x(org_node_id uuid, position_id uuid);
      v_args := jsonb_build_object('user', v_user, 'items', v_items);
      v_scope := array(select n from (select ua.org_node_id n from public.user_assignments ua where ua.user_id = v_user
                                      union select y.n from jsonb_to_recordset(v_items) as y(n uuid, p uuid)) s);
      v_sum := 'Ubah penugasan ' || coalesce(v_name, '?') || ': ' || coalesce((
        select string_agg(coalesce(nd.name, '?') || ' — ' || coalesce(po.name, '?'), '; ' order by nd.name)
          from jsonb_to_recordset(v_items) as y(n uuid, p uuid)
          left join public.org_nodes nd on nd.id = y.n left join public.positions po on po.id = y.p), '(tanpa penugasan)');
    when 'aktifkan_akun', 'nonaktifkan_akun', 'hapus_akun' then
      v_args := jsonb_build_object('user', v_user);
      v_scope := array(select ua.org_node_id from public.user_assignments ua where ua.user_id = v_user);
    when 'ubah_role_akun' then
      v_args := jsonb_build_object('user', v_user, 'role', p_args ->> 'role');
      v_scope := array(select ua.org_node_id from public.user_assignments ua where ua.user_id = v_user);
      v_sum := v_sum || ' menjadi ' || coalesce(public.role_label((p_args ->> 'role')::public.app_role), '?');
      v_ceo := (p_args ->> 'role') = 'super_admin';
    when 'ubah_jabatan_node' then
      v_args := jsonb_build_object('node', v_node, 'position', nullif(p_args ->> 'position', '')::uuid, 'role', p_args ->> 'role');
      v_scope := array[v_node];
      v_sum := coalesce((select 'Jabatan ' || po.name || ' di ' || nd.name || case when p_args ->> 'role' is null then ': dihapus' else ': hak akses ' || public.role_label((p_args ->> 'role')::public.app_role) end
                           from public.org_nodes nd, public.positions po where nd.id = v_node and po.id = nullif(p_args ->> 'position', '')::uuid), v_sum);
    when 'selaraskan_role' then
      v_args := '{}'::jsonb; v_ceo := true;
      v_sum := 'Selaraskan role semua akun dengan jabatannya';
    when 'tunjuk_admin', 'ubah_cakupan_admin' then
      v_args := jsonb_build_object('user', v_user, 'node', v_node); v_ceo := true;
      v_sum := v_sum || ' untuk ' || coalesce((select nd.name from public.org_nodes nd where nd.id = v_node), '?');
    when 'cabut_super_admin' then
      v_args := jsonb_build_object('user', v_user); v_ceo := true;
    when 'ubah_kedalaman_admin' then
      v_args := jsonb_build_object('node', v_node, 'depth', p_args ->> 'depth'); v_ceo := true;
      v_sum := 'Kedalaman Super Admin ' || coalesce((select nd.name from public.org_nodes nd where nd.id = v_node), '?') || ' menjadi ' || coalesce(p_args ->> 'depth', '?');
    when 'atur_auditor' then
      v_args := jsonb_build_object('user', v_user, 'on', coalesce((p_args ->> 'on')::boolean, false)); v_ceo := true;
      v_sum := case when (p_args ->> 'on')::boolean then 'Beri' else 'Cabut' end || ' penugasan Auditor ' || coalesce(v_name, '?');
    when 'akses_rapat_admin' then
      v_args := jsonb_build_object('meeting', nullif(p_args ->> 'meeting', '')::uuid, 'user', v_user, 'can_edit', coalesce((p_args ->> 'can_edit')::boolean, false)); v_ceo := true;
      v_sum := 'Beri izin ' || case when (p_args ->> 'can_edit')::boolean then 'edit' else 'baca' end || ' rapat kepada ' || coalesce(v_name, '?') || ' (koordinasi Super Admin)';
    when 'penanggung_jawab_rapat' then
      v_args := jsonb_build_object('meeting', nullif(p_args ->> 'meeting', '')::uuid, 'user', v_user); v_ceo := true;
      v_sum := 'Tetapkan ' || coalesce(v_name, '?') || ' sebagai penanggung jawab utama rapat (koordinasi Super Admin)';
    else
      raise exception 'Jenis tindakan tidak dikenal.' using errcode = '22023';
  end case;

  -- Terhadap Super Admin, tanpa node terdampak, atau yang menyentuh tingkat grup: hanya CEO atau wakilnya.
  v_ceo := v_ceo or v_is_sa or cardinality(v_scope) = 0
           or exists (select 1 from public.org_nodes nd where nd.id = any (v_scope) and nd.kind = 'grup');

  return query select v_user, v_args, v_scope, v_ceo, v_sum;
end;
$$;

revoke all on function public.approval_descriptor(text, jsonb) from public, anon, authenticated;

-- Boleh menyetujui? CEO, wakil yang ditunjuk CEO, atau Direktur/Mudir yang cakupannya meliputi SEMUA node terdampak (bila bukan khusus CEO);
-- tanpa CEO dan wakil aktif, Super Admin Grup lain. Tidak pernah pemohon sendiri.
drop function public.admin_approver_eligible(uuid, uuid);
create function public.admin_approver_eligible(p_user uuid, p_requester uuid, p_scope uuid[], p_ceo_only boolean)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user is distinct from p_requester
     and exists (select 1 from public.profiles pr where pr.id = p_user and pr.is_active)
     and (
       exists (select 1 from public.profiles pr where pr.id = p_user and pr.role = 'ceo')
       or exists (select 1 from public.approval_delegates d where d.user_id = p_user)
       or (not p_ceo_only and cardinality(p_scope) > 0
           and exists (select 1 from public.profiles pr where pr.id = p_user and pr.role = 'direktur_unit')
           and not exists (select 1 from unnest(p_scope) n where n not in (select public.user_role_scope(p_user, array['direktur_unit']))))
       or (
         not exists (select 1 from public.profiles c where c.is_active and (c.role = 'ceo' or c.id in (select d.user_id from public.approval_delegates d)))
         and exists (select 1 from public.profiles pr where pr.id = p_user and pr.role = 'super_admin'
                      and not exists (select 1 from public.admin_scopes s where s.user_id = pr.id))
       )
     );
$$;

revoke all on function public.admin_approver_eligible(uuid, uuid, uuid[], boolean) from public, anon, authenticated;

drop function public.require_admin_approval(text, uuid);
create function public.require_admin_approval(p_action text, p_args jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  d      record;
  v_id   uuid;
  v_who  text;
begin
  select * into d from public.approval_descriptor(p_action, p_args);

  select a.id into v_id
    from public.admin_approvals a
   where a.action = p_action and a.args = d.args and a.requested_by = (select auth.uid())
     and a.status = 'disetujui' and a.expires_at > now()
   order by a.decided_at desc
   limit 1
   for update;

  if v_id is null then
    -- detail memuat tindakan dan argumen ASLI agar aplikasi dapat mengajukan permintaan yang tepat secara otomatis.
    raise exception 'Tindakan ini perlu persetujuan pihak berwenang. Permintaan diajukan otomatis atau dapat diajukan di halaman Persetujuan Administrasi.'
      using errcode = 'YP403', detail = jsonb_build_object('action', p_action, 'args', p_args)::text;
  end if;

  update public.admin_approvals set status = 'dipakai', used_at = now() where id = v_id
    returning (select p.full_name from public.profiles p where p.id = approver) into v_who;

  perform public.write_audit('Gunakan persetujuan', 'Persetujuan', d.summary, 'Persetujuan ' || coalesce(v_who, 'pihak berwenang') || ' dipakai.');
end;
$$;

revoke all on function public.require_admin_approval(text, jsonb) from public, anon, authenticated;

-- Mengajukan permintaan untuk tindakan beserta argumennya (sama dengan argumen yang dipakai fungsi pelaksananya).
drop function public.admin_request_approval(text, uuid, text);
create function public.admin_request_approval(p_action text, p_args jsonb, p_reason text)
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

  insert into public.admin_approvals (action, target_user, requested_by, reason, args, scope_nodes, ceo_only, summary)
  values (p_action, d.target_user, v_uid, v_reason, d.args, d.scope_nodes, d.ceo_only, d.summary)
  returning id into v_id;

  perform public.notify_request(
    array(select pr.id from public.profiles pr where pr.is_active and public.admin_approver_eligible(pr.id, v_uid, d.scope_nodes, d.ceo_only)),
    'Ada permintaan persetujuan yang menunggu keputusan Anda: ' || left(d.summary, 200));

  perform public.write_audit('Ajukan persetujuan', 'Persetujuan', d.summary, 'Permintaan persetujuan diajukan.',
    jsonb_build_array(jsonb_build_object('field', 'Alasan', 'before', null, 'after', v_reason)));

  return v_id;
end;
$$;

revoke all on function public.admin_request_approval(text, jsonb, text) from public, anon;
grant execute on function public.admin_request_approval(text, jsonb, text) to authenticated;

drop function public.admin_pending_approvals();
create function public.admin_pending_approvals()
returns table (id uuid, action text, action_label text, target_name text, requester_name text, reason text, created_at timestamptz, summary text)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.action, public.action_label(a.action), coalesce(t.full_name, '—'), r.full_name, a.reason, a.created_at, a.summary
    from public.admin_approvals a
    left join public.profiles t on t.id = a.target_user
    left join public.profiles r on r.id = a.requested_by
   where a.status = 'menunggu' and a.created_at > now() - interval '24 hours'
     and public.is_session_valid() and public.admin_approver_eligible((select auth.uid()), a.requested_by, a.scope_nodes, a.ceo_only)
   order by a.created_at;
$$;

revoke all on function public.admin_pending_approvals() from public, anon;
grant execute on function public.admin_pending_approvals() to authenticated;

drop function public.admin_my_approvals();
create function public.admin_my_approvals()
returns table (id uuid, action text, action_label text, target_name text, reason text, status text, created_at timestamptz, decided_at timestamptz, expires_at timestamptz, approver_name text, summary text)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.action, public.action_label(a.action), coalesce(t.full_name, '—'), a.reason,
         case when a.status = 'disetujui' and a.expires_at <= now() then 'kedaluwarsa' else a.status end,
         a.created_at, a.decided_at, a.expires_at, ap.full_name, a.summary
    from public.admin_approvals a
    left join public.profiles t on t.id = a.target_user
    left join public.profiles ap on ap.id = a.approver
   where a.requested_by = (select auth.uid()) and public.is_session_valid()
   order by a.created_at desc
   limit 30;
$$;

revoke all on function public.admin_my_approvals() from public, anon;
grant execute on function public.admin_my_approvals() to authenticated;

create or replace function public.admin_decide_approval(p_id uuid, p_approve boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a public.admin_approvals;
begin
  select * into v_a from public.admin_approvals a where a.id = p_id for update;

  if v_a.id is null or v_a.status <> 'menunggu' or v_a.created_at <= now() - interval '24 hours' then
    raise exception 'Permintaan tidak ditemukan atau sudah diputuskan.' using errcode = 'P0002';
  end if;
  if not public.is_session_valid() or not public.admin_approver_eligible((select auth.uid()), v_a.requested_by, v_a.scope_nodes, v_a.ceo_only) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.admin_reauth r where r.user_id = (select auth.uid()) and r.at > now() - interval '5 minutes') then
    raise exception 'Verifikasi kata sandi Anda diperlukan.' using errcode = 'YP401';
  end if;

  update public.admin_approvals
     set status = case when p_approve then 'disetujui' else 'ditolak' end, approver = (select auth.uid()), decided_at = now(),
         expires_at = case when p_approve then now() + interval '30 minutes' end
   where id = p_id;
  delete from public.admin_reauth where user_id = (select auth.uid()); -- sekali pakai

  perform public.notify_request(array[v_a.requested_by],
    case when p_approve then 'Permintaan persetujuan disetujui (berlaku 30 menit): ' else 'Permintaan persetujuan ditolak: ' end || left(v_a.summary, 200));

  perform public.write_audit(case when p_approve then 'Setujui' else 'Tolak' end, 'Persetujuan', v_a.summary,
    'Permintaan ' || case when p_approve then 'disetujui.' else 'ditolak.' end);
end;
$$;

-- Wakil penyetuju yang ditunjuk CEO (CEO sering tidak dapat online). Wakil: akun aktif berrole CEO atau Direktur/Mudir Unit.
create function public.admin_set_approval_delegate(p_user uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  if not public.is_session_valid() or not exists (select 1 from public.profiles pr where pr.id = (select auth.uid()) and pr.role = 'ceo' and pr.is_active) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select pr.full_name into v_name from public.profiles pr where pr.id = p_user and pr.is_active and pr.role in ('ceo', 'direktur_unit');

  if v_name is null then
    raise exception 'Wakil harus akun aktif berrole CEO atau Direktur/Mudir Unit.' using errcode = '22023';
  end if;
  if p_user = (select auth.uid()) then
    raise exception 'CEO tidak perlu menunjuk dirinya sendiri.' using errcode = '22023';
  end if;

  if p_on then
    insert into public.approval_delegates (user_id, delegated_by) values (p_user, (select auth.uid())) on conflict (user_id) do nothing;
  else
    delete from public.approval_delegates where user_id = p_user;
  end if;

  perform public.write_audit(case when p_on then 'Tunjuk wakil penyetuju' else 'Cabut wakil penyetuju' end, 'Pengguna', v_name,
    case when p_on then 'Ditunjuk CEO sebagai wakil penyetuju tindakan administrasi.' else 'Penunjukan wakil penyetuju dicabut.' end);
end;
$$;

revoke all on function public.admin_set_approval_delegate(uuid, boolean) from public, anon;
grant execute on function public.admin_set_approval_delegate(uuid, boolean) to authenticated;

-- Calon wakil (untuk CEO): akun aktif berrole CEO atau Direktur/Mudir Unit, dengan status wakil.
create function public.approval_delegate_candidates()
returns table (id uuid, full_name text, role public.app_role, is_delegate boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select pr.id, pr.full_name, pr.role, exists (select 1 from public.approval_delegates d where d.user_id = pr.id)
    from public.profiles pr
   where public.is_session_valid() and exists (select 1 from public.profiles me where me.id = (select auth.uid()) and me.role = 'ceo' and me.is_active)
     and pr.is_active and pr.role in ('ceo', 'direktur_unit') and pr.id <> (select auth.uid())
   order by pr.full_name;
$$;

revoke all on function public.approval_delegate_candidates() from public, anon;
grant execute on function public.approval_delegate_candidates() to authenticated;

-- Fungsi pelaksana yang kini mensyaratkan persetujuan.
create or replace function public.admin_set_user_assignments(p_user uuid, p_items jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer;
  v_added   integer;
begin
  if not public.can_admin_user(p_user) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  if not exists (select 1 from public.profiles p where p.id = p_user) then
    raise exception 'Pengguna tidak ditemukan.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Format penugasan tidak valid.';
  end if;

  if jsonb_array_length(p_items) > 20 then
    raise exception 'Maksimal 20 penugasan per pengguna.';
  end if;

  -- Super Admin Unit hanya menugaskan ke node dalam cakupannya; Super Admin Grup tidak menugaskan ke unit yang punya Super Admin sendiri.
  if exists (select 1 from jsonb_to_recordset(p_items) as x(org_node_id uuid, position_id uuid) where not public.can_admin_node(x.org_node_id))
     or (public.is_super_admin() and exists (select 1 from jsonb_to_recordset(p_items) as y(org_node_id uuid, position_id uuid) where public.node_has_scoped_admin(y.org_node_id))) then
    raise exception 'Penugasan di luar cakupan administrasi Anda. Unit yang diurus Super Admin sendiri diatur olehnya.' using errcode = '42501';
  end if;

  if (select count(*) from jsonb_to_recordset(p_items) as x(org_node_id uuid, position_id uuid))
     <> (select count(*) from (
           select distinct x.org_node_id, x.position_id
             from jsonb_to_recordset(p_items) as x(org_node_id uuid, position_id uuid)
         ) d) then
    raise exception 'Ada penugasan ganda.';
  end if;

  -- Setiap perubahan penugasan (hak akses) memerlukan persetujuan pihak berwenang (M62); simpan tanpa perubahan tidak.
  if exists (select 1 from public.user_assignments ua where ua.user_id = p_user and not exists (
               select 1 from jsonb_to_recordset(p_items) as x(org_node_id uuid, position_id uuid) where x.org_node_id = ua.org_node_id and x.position_id = ua.position_id))
     or exists (select 1 from jsonb_to_recordset(p_items) as y(org_node_id uuid, position_id uuid) where not exists (
               select 1 from public.user_assignments ua where ua.user_id = p_user and ua.org_node_id = y.org_node_id and ua.position_id = y.position_id)) then
    perform public.require_admin_approval('ubah_penugasan', jsonb_build_object('user', p_user, 'items', p_items));
  end if;

  delete from public.user_assignments ua
   where ua.user_id = p_user
     and not exists (
       select 1 from jsonb_to_recordset(p_items) as x(org_node_id uuid, position_id uuid)
        where x.org_node_id = ua.org_node_id and x.position_id = ua.position_id
     );
  get diagnostics v_deleted = row_count;

  insert into public.user_assignments (user_id, org_node_id, position_id)
  select p_user, x.org_node_id, x.position_id
    from jsonb_to_recordset(p_items) as x(org_node_id uuid, position_id uuid)
   where not exists (
     select 1 from public.user_assignments ua
      where ua.user_id = p_user
        and ua.org_node_id = x.org_node_id
        and ua.position_id = x.position_id
   );
  get diagnostics v_added = row_count;

  if v_deleted + v_added = 0 then
    return false;
  end if;

  -- Mengubah profil memicu profiles_end_sessions (sesi akun ini saja berakhir). Pemilik tidak dapat melakukannya sendiri.
  if p_user is distinct from (select auth.uid()) then
    update public.profiles set updated_at = now() where id = p_user;
    perform public.account_notice_create(p_user, 'penugasan_diubah',
      'Penugasan unit atau jabatan Anda diubah oleh administrator dan sesi Anda diakhiri. Masuk kembali untuk melanjutkan.');
  end if;

  return true;
end;
$$;

create or replace function public.admin_set_user_active(p_user uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old  boolean;
  v_name text;
begin
  if not public.can_admin_user(p_user) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  v_old  := (select p.is_active from public.profiles p where p.id = p_user);
  v_name := (select p.full_name from public.profiles p where p.id = p_user);

  if v_old is null then
    raise exception 'Pengguna tidak ditemukan.';
  end if;

  if v_old = p_active then
    return;
  end if;

  perform public.require_admin_approval(case when p_active then 'aktifkan_akun' else 'nonaktifkan_akun' end, jsonb_build_object('user', p_user));

  update public.profiles set is_active = p_active where id = p_user;

  perform public.write_audit(
    case when p_active then 'Aktifkan' else 'Nonaktifkan' end,
    'Pengguna', v_name,
    case when p_active then 'Akun diaktifkan kembali.' else 'Akun dinonaktifkan.' end,
    jsonb_build_array(jsonb_build_object(
      'field', 'Status',
      'before', case when v_old then 'Aktif' else 'Nonaktif' end,
      'after',  case when p_active then 'Aktif' else 'Nonaktif' end
    ))
  );
end;
$$;

create or replace function public.admin_delete_user(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_name  text;
  v_role  public.app_role;
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  if p_user = (select auth.uid()) then
    raise exception 'Anda tidak dapat menghapus akun sendiri.';
  end if;

  v_email := (select u.email::text from auth.users u where u.id = p_user);
  v_name  := (select p.full_name from public.profiles p where p.id = p_user);
  v_role  := (select p.role from public.profiles p where p.id = p_user);

  if v_email is null and v_name is null then
    raise exception 'Pengguna tidak ditemukan.';
  end if;

  perform public.require_admin_approval('hapus_akun', jsonb_build_object('user', p_user));

  perform public.write_audit(
    'Hapus', 'Pengguna', coalesce(v_name, v_email),
    'Akun dihapus permanen: ' || coalesce(v_email, '(tanpa email)'),
    jsonb_build_array(
      jsonb_build_object('field', 'Email', 'before', v_email),
      jsonb_build_object('field', 'Role',  'before', v_role::text)
    )
  );

  delete from auth.users where id = p_user;
end;
$$;

create or replace function public.admin_set_user_role(p_user uuid, p_role public.app_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old     public.app_role;
  v_name    text;
  v_derived public.app_role;
  v_new     public.app_role := p_role;
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  v_old  := (select p.role from public.profiles p where p.id = p_user);
  v_name := (select p.full_name from public.profiles p where p.id = p_user);

  if v_old is null then
    raise exception 'Pengguna tidak ditemukan.';
  end if;

  v_derived := public.derived_account_role(p_user);

  if v_new <> 'super_admin' and v_derived is not null then
    -- Mencabut Super Admin: role kembali mengikuti jabatan. Mengubah role lain: harus sama dengan hak akses jabatan.
    if v_old = 'super_admin' then
      v_new := v_derived;
    elsif not (v_new = v_derived or (v_new in ('notulis', 'pimpinan_rapat') and v_derived = 'staff')) then
      raise exception 'Hak akses akun ini ditentukan oleh jabatannya (%). Ubah penugasan akun untuk mengubah hak aksesnya.', public.role_label(v_derived)
        using errcode = '22023';
    end if;
  end if;

  if v_old = v_new then
    return;
  end if;

  if v_old = 'super_admin' and v_new <> 'super_admin' then
    perform public.require_admin_approval('cabut_super_admin', jsonb_build_object('user', p_user));
  else
    perform public.require_admin_approval('ubah_role_akun', jsonb_build_object('user', p_user, 'role', v_new::text));
  end if;

  update public.profiles set role = v_new where id = p_user;

  perform public.write_audit(
    'Ubah role', 'Pengguna', v_name, 'Role pengguna diubah.',
    jsonb_build_array(jsonb_build_object('field', 'Role', 'before', v_old::text, 'after', v_new::text))
  );
end;
$$;

create or replace function public.admin_save_node_position(p_node uuid, p_position uuid, p_role public.app_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_node public.org_nodes;
  v_pos  public.positions;
  v_old  public.app_role;
  v_user uuid;
begin
  if not public.can_admin_node(p_node) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select * into v_node from public.org_nodes n where n.id = p_node;
  select * into v_pos from public.positions p where p.id = p_position and p.is_active;

  if v_node.id is null or v_node.is_active is not true then
    raise exception 'Unit atau departemen tidak ditemukan atau tidak aktif.' using errcode = '22023';
  end if;
  if v_pos.id is null then
    raise exception 'Jabatan tidak ditemukan atau tidak aktif.' using errcode = '22023';
  end if;
  if p_role is null or p_role not in ('ceo', 'direktur_unit', 'manager', 'kepala_divisi', 'staff') then
    raise exception 'Role jabatan tidak valid.' using errcode = '22023';
  end if;

  select np.app_role into v_old from public.node_positions np where np.org_node_id = p_node and np.position_id = p_position;

  if v_old is distinct from p_role then
    perform public.require_admin_approval('ubah_jabatan_node', jsonb_build_object('node', p_node, 'position', p_position, 'role', p_role::text));
  end if;

  insert into public.node_positions (org_node_id, position_id, app_role)
  values (p_node, p_position, p_role)
  on conflict (org_node_id, position_id) do update set app_role = excluded.app_role;

  if v_old is not null and v_old <> p_role then
    for v_user in select ua.user_id from public.user_assignments ua where ua.org_node_id = p_node and ua.position_id = p_position loop
      perform public.resync_account_role(v_user);
    end loop;
  end if;

  perform public.write_audit(case when v_old is null then 'Tambah jabatan' else 'Ubah jabatan' end, 'Jabatan',
    v_node.name || ' · ' || v_pos.name, 'Jabatan di struktur organisasi disimpan (hak: ' || public.role_label(p_role) || ').');
end;
$$;

create or replace function public.admin_remove_node_position(p_node uuid, p_position uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_label text;
  v_held  integer;
begin
  if not public.can_admin_node(p_node) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select n.name || ' · ' || p.name into v_label
    from public.node_positions np
    join public.org_nodes n on n.id = np.org_node_id
    join public.positions p on p.id = np.position_id
   where np.org_node_id = p_node and np.position_id = p_position;

  if v_label is null then
    raise exception 'Jabatan tidak ditemukan di unit ini.' using errcode = 'P0002';
  end if;

  select count(*) into v_held from public.user_assignments ua where ua.org_node_id = p_node and ua.position_id = p_position;

  if v_held > 0 then
    raise exception 'Jabatan ini masih dipegang % akun. Pindahkan penugasannya lebih dulu.', v_held using errcode = '23503';
  end if;

  perform public.require_admin_approval('ubah_jabatan_node', jsonb_build_object('node', p_node, 'position', p_position, 'role', null::text));

  delete from public.node_positions where org_node_id = p_node and position_id = p_position;

  perform public.write_audit('Hapus jabatan', 'Jabatan', v_label, 'Jabatan dihapus dari struktur organisasi.');
end;
$$;

create or replace function public.admin_realign_account_roles()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row   record;
  v_count integer := 0;
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  perform public.require_admin_approval('selaraskan_role', '{}'::jsonb);

  for v_row in select p.id from public.profiles p where p.role <> 'super_admin' and p.is_active order by p.full_name loop
    if public.resync_account_role(v_row.id) then
      v_count := v_count + 1;
    end if;
  end loop;

  return v_count;
end;
$$;

create or replace function public.admin_set_node_admin(p_user uuid, p_node uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_node  public.org_nodes;
  v_name  text;
  v_role  public.app_role;
begin
  if not public.is_any_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select * into v_node from public.org_nodes n where n.id = p_node and n.is_active;

  if v_node.id is null then
    raise exception 'Unit atau departemen tidak ditemukan atau tidak aktif.' using errcode = '22023';
  end if;

  select pr.full_name, pr.role into v_name, v_role from public.profiles pr where pr.id = p_user and pr.is_active;

  if v_name is null then
    raise exception 'Pengguna tidak ditemukan atau tidak aktif.' using errcode = '22023';
  end if;
  if p_user = (select auth.uid()) then
    raise exception 'Anda tidak dapat menunjuk diri sendiri.' using errcode = '22023';
  end if;

  if public.is_super_admin() then
    if v_node.kind <> 'unit' then
      raise exception 'Super Admin Grup hanya menunjuk Super Admin Unit. Super Admin turunan ditunjuk oleh Super Admin unitnya.' using errcode = '22023';
    end if;
    if v_role = 'super_admin' and not exists (select 1 from public.admin_scopes s where s.user_id = p_user) then
      raise exception 'Akun ini sudah Super Admin Grup.' using errcode = '22023';
    end if;
  else
    -- Super Admin Unit: node di bawah cakupannya (bukan cakupannya sendiri), pada unit berkedalaman divisi.
    if p_node not in (select public.my_admin_nodes()) or p_node in (select s.org_node_id from public.admin_scopes s where s.user_id = (select auth.uid())) then
      raise exception 'Node di luar cakupan Anda.' using errcode = '42501';
    end if;
    if v_node.kind not in ('departemen', 'divisi') then
      raise exception 'Super Admin turunan hanya untuk departemen atau divisi.' using errcode = '22023';
    end if;
    if not exists (select 1 from public.org_nodes u where u.kind = 'unit' and u.admin_depth = 'divisi'
                    and u.id in (select s.org_node_id from public.admin_scopes s where s.user_id = (select auth.uid()))) then
      raise exception 'Unit Anda belum diizinkan memiliki Super Admin turunan (kedalaman "divisi").' using errcode = '42501';
    end if;
    if v_role = 'super_admin' then
      raise exception 'Akun ini sudah Super Admin.' using errcode = '22023';
    end if;
  end if;

  perform public.require_admin_approval('tunjuk_admin', jsonb_build_object('user', p_user, 'node', p_node));

  update public.profiles set role = 'super_admin' where id = p_user and role <> 'super_admin';

  insert into public.admin_scopes (user_id, org_node_id, appointed_by) values (p_user, p_node, (select auth.uid()))
  on conflict (user_id) do update set org_node_id = excluded.org_node_id, appointed_by = excluded.appointed_by;

  perform public.write_audit('Tunjuk Super Admin', 'Pengguna', v_name, 'Ditunjuk sebagai Super Admin untuk ' || v_node.name || '.',
    jsonb_build_array(jsonb_build_object('field', 'Cakupan', 'before', null, 'after', v_node.name)));
end;
$$;

create or replace function public.admin_remove_node_admin(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name    text;
  v_scope   uuid;
  v_derived public.app_role;
begin
  if not public.is_any_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select s.org_node_id into v_scope from public.admin_scopes s where s.user_id = p_user;

  if v_scope is null then
    raise exception 'Akun ini bukan Super Admin Unit.' using errcode = '22023';
  end if;
  -- Super Admin Grup mencabut siapa pun; Super Admin Unit hanya yang di bawah cakupannya (bukan dirinya sendiri).
  if not public.is_super_admin() and (p_user = (select auth.uid()) or v_scope not in (select public.my_admin_nodes())) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  perform public.require_admin_approval('cabut_super_admin', jsonb_build_object('user', p_user));

  v_name := (select pr.full_name from public.profiles pr where pr.id = p_user);
  v_derived := coalesce(public.derived_account_role(p_user), 'staff');

  delete from public.admin_scopes where user_id = p_user;
  update public.profiles set role = v_derived where id = p_user;

  perform public.write_audit('Cabut Super Admin', 'Pengguna', v_name, 'Cakupan Super Admin dicabut.',
    jsonb_build_array(jsonb_build_object('field', 'Role', 'before', 'super_admin', 'after', v_derived::text)));
end;
$$;

create or replace function public.admin_set_unit_admin_depth(p_unit uuid, p_depth text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_unit  public.org_nodes;
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if p_depth is null or p_depth not in ('unit', 'divisi') then
    raise exception 'Kedalaman harus "unit" atau "divisi".' using errcode = '22023';
  end if;

  select * into v_unit from public.org_nodes n where n.id = p_unit and n.kind = 'unit';

  if v_unit.id is null then
    raise exception 'Unit tidak ditemukan.' using errcode = 'P0002';
  end if;
  if v_unit.admin_depth = p_depth then
    return;
  end if;

  -- Menurunkan ke "unit" ditolak selama masih ada Super Admin turunan: cabut dulu masing-masing (tindakan itu memerlukan persetujuan CEO, Tahap G).
  if p_depth = 'unit' and exists (
       select 1 from public.admin_scopes sc
        where sc.org_node_id <> p_unit and sc.org_node_id in (
          with recursive d as (select n.id from public.org_nodes n where n.parent_id = p_unit union select n.id from public.org_nodes n join d on n.parent_id = d.id) select id from d)) then
    raise exception 'Masih ada Super Admin turunan di unit ini. Cabut dulu penunjukannya sebelum menurunkan kedalaman.' using errcode = '22023';
  end if;

  perform public.require_admin_approval('ubah_kedalaman_admin', jsonb_build_object('node', p_unit, 'depth', p_depth));

  update public.org_nodes set admin_depth = p_depth where id = p_unit;

  perform public.write_audit('Ubah', 'Organisasi', v_unit.name, 'Kedalaman Super Admin unit diubah.',
    jsonb_build_array(jsonb_build_object('field', 'Kedalaman', 'before', v_unit.admin_depth, 'after', p_depth)));
end;
$$;

create or replace function public.admin_set_auditor(p_user uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select p.full_name into v_name from public.profiles p where p.id = p_user and p.role <> 'super_admin';

  if v_name is null then
    raise exception 'Pengguna tidak ditemukan atau sudah Super Admin.' using errcode = 'P0002';
  end if;

  perform public.require_admin_approval('atur_auditor', jsonb_build_object('user', p_user, 'on', p_on));

  if p_on then
    insert into public.audit_viewers (user_id, granted_by) values (p_user, (select auth.uid())) on conflict (user_id) do nothing;
  else
    delete from public.audit_viewers where user_id = p_user;
  end if;

  perform set_config('yp.audit_entity', p_user::text, true);
  perform public.write_audit(case when p_on then 'Beri akses auditor' else 'Cabut akses auditor' end, 'Pengguna', v_name,
    case when p_on then 'Penugasan Auditor (baca Audit Log) diberikan.' else 'Penugasan Auditor dicabut.' end);
end;
$$;

create or replace function public.admin_grant_meeting_access(p_meeting uuid, p_user uuid, p_can_edit boolean, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m   public.meetings;
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_note, ''))) not between 5 and 300 then
    raise exception 'Catatan koordinasi wajib diisi (5 sampai 300 karakter).' using errcode = '22023';
  end if;

  select * into v_m from public.meetings where id = p_meeting and deleted_at is null for update;

  if not found then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;
  if not public.meeting_needs_coordination(v_m.id) then
    raise exception 'Rapat ini sudah punya penanggung jawab utama.' using errcode = '42501';
  end if;
  if p_user is null or not exists (select 1 from public.profiles p where p.id = p_user and p.is_active and p.role <> 'super_admin') then
    raise exception 'Pengguna harus aktif.' using errcode = '22023';
  end if;
  if exists (select 1 from public.meeting_access a where a.meeting_id = v_m.id and a.user_id = p_user) then
    raise exception 'Pengguna ini sudah memiliki izin akses.' using errcode = '22023';
  end if;

  perform public.require_admin_approval('akses_rapat_admin', jsonb_build_object('meeting', p_meeting, 'user', p_user, 'can_edit', coalesce(p_can_edit, false)));

  insert into public.meeting_access (meeting_id, user_id, granted_by, note, can_edit)
  values (v_m.id, p_user, v_uid, btrim(p_note), coalesce(p_can_edit, false));

  perform public.write_audit('Koordinasi akses', 'Rapat', coalesce(v_m.meeting_number, 'Rapat'),
    'Super Admin memberi izin ' || case when p_can_edit then 'edit' else 'baca' end || '. Catatan: ' || btrim(p_note));
  perform public.notify_meeting(v_m.id, array[p_user], 'undangan',
    'Anda diberi akses ' || case when p_can_edit then 'edit ' else '' end || 'ke rapat "' || v_m.title || '".');
end;
$$;

create or replace function public.admin_set_meeting_primary(p_meeting uuid, p_user uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m   public.meetings;
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_note, ''))) not between 5 and 300 then
    raise exception 'Catatan koordinasi wajib diisi (5 sampai 300 karakter).' using errcode = '22023';
  end if;

  select * into v_m from public.meetings where id = p_meeting and deleted_at is null for update;

  if not found then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;
  if not public.meeting_needs_coordination(v_m.id) then
    raise exception 'Rapat ini sudah punya penanggung jawab utama.' using errcode = '42501';
  end if;
  if p_user is null or not public.is_eligible_manager(p_user, v_m.org_node_id) then
    raise exception 'Penanggung jawab harus pengelola aktif yang cakupannya meliputi rapat.' using errcode = '22023';
  end if;

  perform public.require_admin_approval('penanggung_jawab_rapat', jsonb_build_object('meeting', p_meeting, 'user', p_user));

  insert into public.meeting_managers (meeting_id, user_id, assigned_by) values (v_m.id, p_user, v_uid)
  on conflict (meeting_id, user_id) do nothing;
  delete from public.meeting_access a where a.meeting_id = v_m.id and a.user_id = p_user;
  update public.meeting_managers mm set is_primary = false where mm.meeting_id = v_m.id and mm.is_primary;
  update public.meeting_managers mm set is_primary = true where mm.meeting_id = v_m.id and mm.user_id = p_user;

  perform public.write_audit('Koordinasi penanggung jawab', 'Rapat', coalesce(v_m.meeting_number, 'Rapat'),
    'Super Admin menetapkan penanggung jawab utama. Catatan: ' || btrim(p_note));
  perform public.notify_meeting(v_m.id, array[p_user], 'undangan', 'Anda ditetapkan sebagai penanggung jawab utama rapat "' || v_m.title || '".');
end;
$$;

commit;

-- =====================================================================
-- ROLLBACK (manual): jalankan ulang fungsi pelaksana dari versi sebelumnya (20270107000000, 20270108000000, 20270104000000, 20261223000000,
--   20261231000000), lalu begin; drop function public.approval_delegate_candidates(), public.admin_set_approval_delegate(uuid, boolean),
--   public.approval_descriptor(text, jsonb); drop table public.approval_delegates; commit. (Fungsi persetujuan kembali ke bentuk 20270108000000.)
-- =====================================================================
