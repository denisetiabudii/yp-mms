-- =====================================================================
-- Aturan persetujuan (keputusan pemilik 2026-12-13):
--  * Perubahan atas akun CEO hanya disetujui CEO itu sendiri (bila akunnya masih dapat dipakai); tidak bisa lewat wakil, Direktur, maupun izin.
--  * Akun baru yang belum pernah ditugaskan dan tanpa hak apa pun dapat dihapus, dinonaktifkan, atau dibetulkan tanpa persetujuan (salah undang).
--  * Mengundang akun memerlukan persetujuan; sekali disetujui, penugasan yang tertulis di undangan tidak diminta lagi.
--  * Darurat: bila TIDAK ADA satu pun penyetuju (tanpa CEO/wakil aktif dan tanpa Super Admin Grup lain), Super Admin Grup boleh menjalankan sendiri
--    setelah menunggu 24 jam (berlaku 48 jam); Direktur/Mudir diberi tahu.
--  * CEO dapat memberi IZIN di muka kepada Super Admin: jenis tindakan, unit (dengan atau tanpa turunannya), dan batas waktu. Urusan Super Admin,
--    akun CEO, dan pengangkatan CEO tidak pernah tercakup.
-- =====================================================================

begin;

alter table public.admin_approvals add column emergency_at timestamptz;
alter table public.admin_approvals drop constraint admin_approvals_action_check;
alter table public.admin_approvals add constraint admin_approvals_action_check check (action in (
  'cabut_super_admin', 'nonaktifkan_akun', 'aktifkan_akun', 'hapus_akun', 'ubah_cakupan_admin', 'tunjuk_admin', 'ubah_penugasan', 'ubah_role_akun',
  'ubah_jabatan_node', 'selaraskan_role', 'ubah_kedalaman_admin', 'atur_auditor', 'akses_rapat_admin', 'penanggung_jawab_rapat',
  'mutasi_butuh', 'mutasi_lepas', 'mutasi_eksekusi_induk', 'mutasi_eksekusi_tujuan',
  'tambah_node', 'ubah_node', 'aktif_node', 'tambah_jabatan_master', 'ubah_jabatan_master', 'hapus_jabatan_master', 'ubah_pengaturan', 'simpan_jenis_rapat', 'simpan_tim', 'anggota_tim', 'ubah_profil_akun',
  'undang_akun'));

create table public.admin_grants (
  id               uuid primary key default gen_random_uuid(),
  grantee          uuid not null references public.profiles (id) on delete cascade,
  granted_by       uuid references public.profiles (id) on delete set null,
  categories       text[] not null check (cardinality(categories) > 0 and categories <@ array['tambah', 'ubah', 'penugasan', 'status', 'hapus']),
  node_id          uuid references public.org_nodes (id) on delete cascade,
  include_children boolean not null default true,
  note             text not null default '',
  created_at       timestamptz not null default now(),
  expires_at       timestamptz not null,
  revoked_at       timestamptz
);
create index admin_grants_grantee_idx on public.admin_grants (grantee, expires_at);
alter table public.admin_grants enable row level security;
revoke all on public.admin_grants from public, anon, authenticated;

create table public.invite_tickets (
  id           uuid primary key default gen_random_uuid(),
  email        text not null,
  requested_by uuid not null references public.profiles (id) on delete cascade,
  items        jsonb not null default '[]'::jsonb,
  role         text,
  created_at   timestamptz not null default now(),
  items_used   boolean not null default false,
  role_used    boolean not null default false
);
alter table public.invite_tickets enable row level security;
revoke all on public.invite_tickets from public, anon, authenticated;

-- Akun yang benar-benar dapat dipakai masuk: aktif dan sudah punya kata sandi sendiri.
create function public.account_usable(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles p where p.id = p_user and p.is_active)
     and not exists (select 1 from public.account_password_pending w where w.user_id = p_user);
$$;

-- Akun baru yang belum pernah diberi apa pun (salah undang): belum pernah ditugaskan dan tanpa hak khusus.
create function public.account_is_fresh(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles p where p.id = p_user and p.role not in ('super_admin', 'ceo', 'direktur_unit'))
     and not exists (select 1 from public.user_assignments ua where ua.user_id = p_user)
     and not exists (select 1 from public.user_assignment_history h where h.user_id = p_user)
     and not exists (select 1 from public.admin_scopes s where s.user_id = p_user)
     and not exists (select 1 from public.audit_viewers v where v.user_id = p_user)
     and not exists (select 1 from public.approval_delegates d where d.user_id = p_user);
$$;

-- Akun CEO yang terdampak sebuah tindakan (bila masih dapat dipakai): hanya ia yang boleh menyetujui.
create function public.approval_owner(p_action text, p_args jsonb)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id
    from public.profiles p
   where p.role = 'ceo' and public.account_usable(p.id)
     and (p.id = nullif(p_args ->> 'user', '')::uuid
          or (p_action = 'ubah_jabatan_node' and exists (select 1 from public.user_assignments ua where ua.user_id = p.id
                and ua.org_node_id = nullif(p_args ->> 'node', '')::uuid and ua.position_id = nullif(p_args ->> 'position', '')::uuid))
          or (p_action like 'mutasi_%' and exists (select 1 from public.staff_transfers t where t.id = nullif(p_args ->> 'transfer', '')::uuid and t.user_id = p.id)))
   order by p.id
   limit 1;
$$;

revoke all on function public.account_usable(uuid), public.account_is_fresh(uuid), public.approval_owner(text, jsonb) from public, anon, authenticated;

drop function public.admin_approver_eligible(uuid, uuid, uuid[], boolean);
create function public.admin_approver_eligible(p_user uuid, p_requester uuid, p_scope uuid[], p_ceo_only boolean, p_owner uuid default null)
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
       or (not p_ceo_only and cardinality(p_scope) > 0
           and exists (select 1 from public.profiles pr where pr.id = p_user and pr.role = 'direktur_unit')
           and not exists (select 1 from unnest(p_scope) n where n not in (select public.user_role_scope(p_user, array['direktur_unit']))))
       or (not p_ceo_only and cardinality(p_scope) > 0
           and exists (select 1 from public.approval_unit_delegates d
                        where d.user_id = p_user and public.unit_approver_eligible(d.user_id, d.org_node_id)
                          and not exists (select 1 from unnest(p_scope) n where not public.org_within(n, d.org_node_id))))
       or (
         not exists (select 1 from public.profiles c where public.account_usable(c.id) and (c.role = 'ceo' or c.id in (select d.user_id from public.approval_delegates d)))
         and exists (select 1 from public.profiles pr where pr.id = p_user and pr.role = 'super_admin'
                      and not exists (select 1 from public.admin_scopes s where s.user_id = pr.id))
       )
     ) end;
$$;

revoke all on function public.admin_approver_eligible(uuid, uuid, uuid[], boolean, uuid) from public, anon, authenticated;

-- Undangan: bentuk baku argumen, unit terdampak, dan ringkasan. Tindakan lain tetap diuraikan fungsi sebelumnya.
alter function public.approval_descriptor(text, jsonb) rename to approval_descriptor_base;
create function public.approval_descriptor(p_action text, p_args jsonb)
returns table (target_user uuid, args jsonb, scope_nodes uuid[], ceo_only boolean, summary text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_items jsonb;
  v_scope uuid[];
  v_args  jsonb;
  v_email text := lower(btrim(coalesce(p_args ->> 'email', '')));
  v_name  text := btrim(coalesce(p_args ->> 'name', ''));
  v_role  text := case when p_args ->> 'role' = 'super_admin' then 'super_admin' end;
begin
  if p_action is distinct from 'undang_akun' then
    return query select * from public.approval_descriptor_base(p_action, p_args);
    return;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('n', x.org_node_id, 'p', x.position_id) order by x.org_node_id, x.position_id), '[]'::jsonb),
         coalesce(array_agg(distinct x.org_node_id), '{}')
    into v_items, v_scope
    from jsonb_to_recordset(coalesce(p_args -> 'items', '[]'::jsonb)) as x(org_node_id uuid, position_id uuid);
  v_args := jsonb_build_object('email', v_email, 'name', v_name, 'role', v_role, 'items', v_items);

  return query select null::uuid, v_args, v_scope,
    v_role is not null or cardinality(v_scope) = 0 or exists (select 1 from public.org_nodes nd where nd.id = any (v_scope) and nd.kind = 'grup'),
    'Undang akun baru ' || v_name || ' (' || v_email || ')' || case when v_role is not null then ' sebagai Super Admin' else '' end || ': ' || coalesce((
      select string_agg(coalesce(nd.name, '?') || ' — ' || coalesce(po.name, '?'), '; ' order by nd.name)
        from jsonb_to_recordset(v_items) as y(n uuid, p uuid)
        left join public.org_nodes nd on nd.id = y.n left join public.positions po on po.id = y.p), '(tanpa penugasan)');
end;
$$;

revoke all on function public.approval_descriptor(text, jsonb) from public, anon, authenticated;
revoke all on function public.approval_descriptor_base(text, jsonb) from public, anon, authenticated;

alter function public.action_label(text) rename to action_label_base;
create function public.action_label(p_action text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_action = 'undang_akun' then 'mengundang akun baru' else public.action_label_base(p_action) end;
$$;

-- Jenis izin yang mencakup sebuah tindakan; null = tidak pernah bisa lewat izin (harus disetujui satu per satu).
create function public.approval_category(p_action text, p_args jsonb, p_target uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_action in ('cabut_super_admin', 'tunjuk_admin', 'ubah_cakupan_admin', 'ubah_kedalaman_admin') then null
    when public.approval_owner(p_action, p_args) is not null then null
    when p_target is not null and exists (select 1 from public.profiles p where p.id = p_target and p.role in ('super_admin', 'ceo')) then null
    when p_args ->> 'role' = 'super_admin' or (p_action in ('ubah_role_akun', 'ubah_jabatan_node') and p_args ->> 'role' = 'ceo') then null
    -- Mengangkat CEO lewat penugasan atau undangan.
    when p_action in ('ubah_penugasan', 'undang_akun') and exists (
           select 1 from jsonb_to_recordset(p_args -> 'items') as x(org_node_id uuid, position_id uuid, n uuid, p uuid)
             join public.node_positions np on np.org_node_id = coalesce(x.org_node_id, x.n) and np.position_id = coalesce(x.position_id, x.p)
            where np.app_role = 'ceo') then null
    when p_action in ('undang_akun', 'tambah_node', 'tambah_jabatan_master') then 'tambah'
    when p_action = 'simpan_jenis_rapat' then case when nullif(p_args ->> 'id', '') is null then 'tambah' else 'ubah' end
    when p_action = 'simpan_tim' then case when nullif(p_args ->> 'team', '') is null then 'tambah' else 'ubah' end
    when p_action in ('ubah_penugasan', 'akses_rapat_admin', 'penanggung_jawab_rapat') or p_action like 'mutasi\_%' then 'penugasan'
    when p_action in ('aktifkan_akun', 'nonaktifkan_akun', 'aktif_node') then 'status'
    when p_action in ('hapus_akun', 'hapus_jabatan_master') then 'hapus'
    else 'ubah'
  end;
$$;

-- Apakah izin yang masih berlaku mencakup SELURUH unit terdampak (tindakan tanpa unit hanya tercakup izin seluruh organisasi).
create function public.admin_grant_covers(p_user uuid, p_category text, p_scope uuid[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with g as (
    select x.node_id, x.include_children
      from public.admin_grants x
     where x.grantee = p_user and x.revoked_at is null and x.expires_at > now() and p_category = any (x.categories)
       and exists (select 1 from public.profiles c where c.id = x.granted_by and c.role = 'ceo' and c.is_active)
  )
  select p_category is not null and (
    exists (select 1 from g where g.node_id is null)
    or (cardinality(p_scope) > 0 and not exists (
          select 1 from unnest(p_scope) n
           where not exists (select 1 from g where g.node_id = n or (g.include_children and public.org_within(n, g.node_id))))));
$$;

revoke all on function public.approval_category(text, jsonb, uuid), public.admin_grant_covers(uuid, text, uuid[]) from public, anon, authenticated;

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

  select a.id into v_id
    from public.admin_approvals a
   where a.action = p_action and a.args = d.args and a.requested_by = v_uid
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
  raise exception 'Tindakan ini perlu persetujuan pihak berwenang. Permintaan diajukan otomatis atau dapat diajukan di halaman Persetujuan Administrasi.'
    using errcode = 'YP403', detail = jsonb_build_object('action', p_action, 'args', p_args)::text;
end;
$$;

revoke all on function public.require_admin_approval(text, jsonb) from public, anon, authenticated;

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
   where a.requested_by = v_uid and a.action = p_action and a.args = d.args and a.status = 'menunggu'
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
    perform public.notify_request(v_to, 'Ada permintaan persetujuan yang menunggu keputusan Anda: ' || left(d.summary, 200));
  else
    perform public.notify_request(array(select pr.id from public.profiles pr where pr.role = 'direktur_unit' and public.account_usable(pr.id)),
      'Pemberitahuan darurat: Super Admin akan menjalankan tindakan tanpa penyetuju: ' || left(d.summary, 300));
  end if;

  perform public.write_audit('Ajukan persetujuan', 'Persetujuan', d.summary, 'Permintaan persetujuan diajukan.',
    jsonb_build_array(jsonb_build_object('field', 'Alasan', 'before', null, 'after', v_reason)));

  return v_id;
end;
$$;

create or replace function public.admin_pending_approvals()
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
     and public.is_session_valid()
     and public.admin_approver_eligible((select auth.uid()), a.requested_by, a.scope_nodes, a.ceo_only, public.approval_owner(a.action, a.args))
   order by a.created_at;
$$;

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
  if not public.is_session_valid()
     or not public.admin_approver_eligible((select auth.uid()), v_a.requested_by, v_a.scope_nodes, v_a.ceo_only, public.approval_owner(v_a.action, v_a.args)) then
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

-- Dipanggil server SEBELUM email undangan dikirim.
create function public.admin_authorize_invite(p_email text, p_full_name text, p_items jsonb, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  d      record;
  v_args jsonb := jsonb_build_object('email', p_email, 'name', p_full_name, 'items', coalesce(p_items, '[]'::jsonb), 'role', p_role);
begin
  if not public.is_any_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if not public.is_super_admin() and (p_role = 'super_admin' or jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0
       or exists (select 1 from jsonb_to_recordset(p_items) as x(org_node_id uuid) where not public.can_admin_node(x.org_node_id))) then
    raise exception 'Penugasan di luar cakupan administrasi Anda.' using errcode = '42501';
  end if;

  perform public.require_admin_approval('undang_akun', v_args);
  select * into d from public.approval_descriptor('undang_akun', v_args);
  delete from public.invite_tickets k where k.created_at <= now() - interval '1 hour';
  insert into public.invite_tickets (email, requested_by, items, role)
  values (d.args ->> 'email', (select auth.uid()), d.args -> 'items', d.args ->> 'role');
end;
$$;

revoke all on function public.admin_authorize_invite(text, text, jsonb, text) from public, anon;
grant execute on function public.admin_authorize_invite(text, text, jsonb, text) to authenticated;

create function public.admin_create_grant(p_grantee uuid, p_categories text[], p_node uuid, p_include_children boolean, p_hours integer, p_note text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id    uuid;
  v_name  text;
  v_cats  text[] := array(select distinct c from unnest(coalesce(p_categories, '{}')) c order by c);
  v_where text := 'seluruh organisasi';
begin
  if not public.is_session_valid() or not exists (select 1 from public.profiles c where c.id = (select auth.uid()) and c.role = 'ceo' and c.is_active) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  select p.full_name into v_name from public.profiles p where p.id = p_grantee and p.role = 'super_admin' and p.is_active;
  if v_name is null then
    raise exception 'Izin hanya diberikan kepada akun Super Admin yang aktif.' using errcode = '22023';
  end if;
  if cardinality(v_cats) = 0 or not v_cats <@ array['tambah', 'ubah', 'penugasan', 'status', 'hapus'] then
    raise exception 'Pilih minimal satu jenis tindakan.' using errcode = '22023';
  end if;
  if p_hours is null or p_hours not between 1 and 2160 then
    raise exception 'Batas waktu izin 1 jam sampai 90 hari.' using errcode = '22023';
  end if;
  if p_node is not null then
    select n.name || case when coalesce(p_include_children, true) then ' dan turunannya' else ' saja' end into v_where
      from public.org_nodes n where n.id = p_node and n.is_active;
    if v_where is null then
      raise exception 'Unit tidak ditemukan atau tidak aktif.' using errcode = '22023';
    end if;
  end if;

  insert into public.admin_grants (grantee, granted_by, categories, node_id, include_children, note, expires_at)
  values (p_grantee, (select auth.uid()), v_cats, p_node, coalesce(p_include_children, true), left(btrim(coalesce(p_note, '')), 300), now() + make_interval(hours => p_hours))
  returning id into v_id;

  perform public.notify_request(array[p_grantee], 'CEO memberi Anda izin (' || array_to_string(v_cats, ', ') || ') untuk ' || v_where || ', berlaku ' || p_hours || ' jam.');
  perform public.write_audit('Beri izin', 'Persetujuan', v_name, 'Izin ' || array_to_string(v_cats, ', ') || ' untuk ' || v_where || ' selama ' || p_hours || ' jam.');

  return v_id;
end;
$$;

create function public.admin_revoke_grant(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_grantee uuid;
begin
  if not public.is_session_valid() or not exists (select 1 from public.profiles c where c.id = (select auth.uid()) and c.role = 'ceo' and c.is_active) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  update public.admin_grants set revoked_at = now() where id = p_id and revoked_at is null returning grantee into v_grantee;
  if v_grantee is null then
    raise exception 'Izin tidak ditemukan atau sudah dicabut.' using errcode = 'P0002';
  end if;
  perform public.notify_request(array[v_grantee], 'Sebuah izin dari CEO dicabut.');
  perform public.write_audit('Cabut izin', 'Persetujuan', (select p.full_name from public.profiles p where p.id = v_grantee), 'Izin dicabut sebelum waktunya.');
end;
$$;

-- CEO melihat semua izin yang berlaku; Super Admin hanya miliknya.
create function public.admin_list_grants()
returns table (id uuid, grantee_id uuid, grantee_name text, categories text[], node_name text, include_children boolean, note text, expires_at timestamptz, granted_by_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select g.id, g.grantee, p.full_name, g.categories, n.name, g.include_children, g.note, g.expires_at, c.full_name
    from public.admin_grants g
    join public.profiles p on p.id = g.grantee
    left join public.profiles c on c.id = g.granted_by
    left join public.org_nodes n on n.id = g.node_id
   where public.is_session_valid() and g.revoked_at is null and g.expires_at > now()
     and (g.grantee = (select auth.uid()) or exists (select 1 from public.profiles me where me.id = (select auth.uid()) and me.role = 'ceo' and me.is_active))
   order by g.expires_at;
$$;

-- Calon penerima izin (untuk CEO): akun Super Admin aktif.
create function public.admin_grant_candidates()
returns table (id uuid, full_name text, scope_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.full_name, n.name
    from public.profiles p
    left join public.admin_scopes s on s.user_id = p.id
    left join public.org_nodes n on n.id = s.org_node_id
   where public.is_session_valid() and exists (select 1 from public.profiles me where me.id = (select auth.uid()) and me.role = 'ceo' and me.is_active)
     and p.role = 'super_admin' and p.is_active
   order by p.full_name;
$$;

revoke all on function public.admin_create_grant(uuid, text[], uuid, boolean, integer, text), public.admin_revoke_grant(uuid), public.admin_list_grants(),
  public.admin_grant_candidates() from public, anon;
grant execute on function public.admin_create_grant(uuid, text[], uuid, boolean, integer, text), public.admin_revoke_grant(uuid), public.admin_list_grants(),
  public.admin_grant_candidates() to authenticated;

commit;

-- =====================================================================
-- ROLLBACK (manual): jalankan ulang require_admin_approval, admin_request_approval, admin_pending_approvals, admin_decide_approval
--   dari 20270109000000 dan admin_approver_eligible dari 20270120000000 (drop versi lima argumen dulu); lalu begin; drop function public.approval_descriptor(text, jsonb),
--   public.action_label(text); alter function public.approval_descriptor_base(text, jsonb) rename to approval_descriptor; alter function public.action_label_base(text)
--   rename to action_label; drop function admin_authorize_invite, admin_create_grant, admin_revoke_grant, admin_list_grants, admin_grant_candidates,
--   admin_grant_covers, approval_category, approval_owner, account_is_fresh, account_usable; drop table public.admin_grants, public.invite_tickets; commit;
-- =====================================================================
