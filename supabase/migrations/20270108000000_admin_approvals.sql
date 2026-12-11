-- =====================================================================
-- Tahap G: persetujuan untuk tindakan terhadap Super Admin (rancangan 3.9, keputusan pemilik 2026-12-11).
-- Mencabut, menonaktifkan, menghapus, atau mengubah cakupan seorang Super Admin tidak dapat dilakukan sepihak: pelaku mengajukan permintaan beralasan,
-- CEO menyetujuinya di aplikasi dengan memasukkan kata sandinya SENDIRI (bukan kata sandi CEO diketik orang lain). Persetujuan terikat pada satu
-- tindakan, satu sasaran, satu pemohon, berlaku 30 menit, sekali pakai, dan dicatat di audit. Bila tidak ada CEO aktif, Super Admin Grup lain
-- (bukan pemohon) dapat menyetujui (empat mata). Verifikasi kata sandi dilakukan server aplikasi dan dicatat lewat approval_record_reauth()
-- (hanya service_role); keputusan hanya sah bila verifikasi itu baru (5 menit). Kata sandi tidak pernah disimpan atau dicatat.
-- =====================================================================

begin;

create table public.admin_approvals (
  id           uuid primary key default gen_random_uuid(),
  action       text not null check (action in ('cabut_super_admin', 'nonaktifkan_akun', 'hapus_akun', 'ubah_cakupan_admin')),
  target_user  uuid not null references public.profiles (id) on delete cascade,
  requested_by uuid references public.profiles (id) on delete set null,
  approver     uuid references public.profiles (id) on delete set null,
  reason       text not null check (char_length(btrim(reason)) between 5 and 300),
  status       text not null default 'menunggu' check (status in ('menunggu', 'disetujui', 'ditolak', 'dipakai')),
  created_at   timestamptz not null default now(),
  decided_at   timestamptz,
  expires_at   timestamptz,
  used_at      timestamptz
);

create index admin_approvals_target_idx on public.admin_approvals (target_user, status);
create unique index admin_approvals_one_pending on public.admin_approvals (requested_by, action, target_user) where status = 'menunggu';

create table public.admin_reauth (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  at      timestamptz not null
);

alter table public.admin_approvals enable row level security;
alter table public.admin_reauth enable row level security;
revoke all on public.admin_approvals, public.admin_reauth from public, anon, authenticated;

create function public.action_label(p_action text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_action
           when 'cabut_super_admin' then 'mencabut Super Admin'
           when 'nonaktifkan_akun' then 'menonaktifkan akun Super Admin'
           when 'hapus_akun' then 'menghapus akun Super Admin'
           when 'ubah_cakupan_admin' then 'mengubah cakupan Super Admin'
         end;
$$;

-- Boleh menyetujui permintaan p_requester? CEO aktif; bila tidak ada CEO aktif, Super Admin Grup lain.
create function public.admin_approver_eligible(p_user uuid, p_requester uuid)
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
       or (
         not exists (select 1 from public.profiles c where c.role = 'ceo' and c.is_active)
         and exists (select 1 from public.profiles pr where pr.id = p_user and pr.role = 'super_admin'
                      and not exists (select 1 from public.admin_scopes s where s.user_id = pr.id))
       )
     );
$$;

revoke all on function public.admin_approver_eligible(uuid, uuid) from public, anon, authenticated;

-- Dipakai fungsi administrasi: mensyaratkan persetujuan yang masih berlaku untuk (tindakan, sasaran) milik pemanggil, lalu menandainya terpakai.
create function public.require_admin_approval(p_action text, p_target uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id   uuid;
  v_who  text;
  v_name text;
begin
  select a.id into v_id
    from public.admin_approvals a
   where a.action = p_action and a.target_user = p_target and a.requested_by = (select auth.uid())
     and a.status = 'disetujui' and a.expires_at > now()
   order by a.decided_at desc
   limit 1
   for update;

  if v_id is null then
    raise exception 'Tindakan ini perlu persetujuan CEO. Ajukan lebih dulu di halaman Persetujuan Administrasi.' using errcode = 'YP403';
  end if;

  update public.admin_approvals set status = 'dipakai', used_at = now() where id = v_id returning (select p.full_name from public.profiles p where p.id = approver) into v_who;
  v_name := (select p.full_name from public.profiles p where p.id = p_target);

  perform public.write_audit('Gunakan persetujuan', 'Pengguna', v_name, 'Persetujuan ' || coalesce(v_who, 'pihak berwenang') || ' dipakai untuk ' || public.action_label(p_action) || '.');
end;
$$;

revoke all on function public.require_admin_approval(text, uuid) from public, anon, authenticated;

-- Mengajukan permintaan persetujuan. Super Admin Grup untuk Super Admin mana pun; Super Admin Unit hanya untuk Super Admin di bawah cakupannya.
create function public.admin_request_approval(p_action text, p_target uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id     uuid;
  v_name   text;
  v_role   public.app_role;
  v_scope  uuid;
  v_reason text := btrim(coalesce(p_reason, ''));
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
  if p_target = (select auth.uid()) then
    raise exception 'Anda tidak dapat mengajukan tindakan terhadap diri sendiri.' using errcode = '22023';
  end if;

  select pr.full_name, pr.role into v_name, v_role from public.profiles pr where pr.id = p_target;

  if v_name is null or v_role <> 'super_admin' then
    raise exception 'Persetujuan hanya untuk tindakan terhadap akun Super Admin.' using errcode = '22023';
  end if;

  select s.org_node_id into v_scope from public.admin_scopes s where s.user_id = p_target;

  if not public.is_super_admin() and (v_scope is null or v_scope not in (select public.my_admin_nodes()) or v_scope in (select s.org_node_id from public.admin_scopes s where s.user_id = (select auth.uid()))) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  insert into public.admin_approvals (action, target_user, requested_by, reason)
  values (p_action, p_target, (select auth.uid()), v_reason)
  returning id into v_id;

  perform public.notify_request(
    array(select pr.id from public.profiles pr where pr.is_active and public.admin_approver_eligible(pr.id, (select auth.uid()))),
    'Ada permintaan persetujuan untuk ' || public.action_label(p_action) || ' yang menunggu keputusan Anda.');

  perform public.write_audit('Ajukan persetujuan', 'Pengguna', v_name, 'Permintaan persetujuan untuk ' || public.action_label(p_action) || ' diajukan.',
    jsonb_build_array(jsonb_build_object('field', 'Alasan', 'before', null, 'after', v_reason)));

  return v_id;
end;
$$;

revoke all on function public.admin_request_approval(text, uuid, text) from public, anon;
grant execute on function public.admin_request_approval(text, uuid, text) to authenticated;

-- Dicatat server aplikasi setelah kata sandi penyetuju terverifikasi (hanya service_role).
create function public.approval_record_reauth(p_user uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.admin_reauth (user_id, at) values (p_user, now())
  on conflict (user_id) do update set at = excluded.at;
$$;

revoke all on function public.approval_record_reauth(uuid) from public, anon, authenticated;
grant execute on function public.approval_record_reauth(uuid) to service_role;

-- Daftar untuk penyetuju: permintaan yang menunggu (maks. 24 jam) dan boleh diputuskan pemanggil.
create function public.admin_pending_approvals()
returns table (id uuid, action text, action_label text, target_name text, requester_name text, reason text, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.action, public.action_label(a.action), t.full_name, r.full_name, a.reason, a.created_at
    from public.admin_approvals a
    join public.profiles t on t.id = a.target_user
    left join public.profiles r on r.id = a.requested_by
   where a.status = 'menunggu' and a.created_at > now() - interval '24 hours'
     and public.is_session_valid() and public.admin_approver_eligible((select auth.uid()), a.requested_by)
   order by a.created_at;
$$;

revoke all on function public.admin_pending_approvals() from public, anon;
grant execute on function public.admin_pending_approvals() to authenticated;

-- Riwayat permintaan milik pemanggil (pemohon).
create function public.admin_my_approvals()
returns table (id uuid, action text, action_label text, target_name text, reason text, status text, created_at timestamptz, decided_at timestamptz, expires_at timestamptz, approver_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.action, public.action_label(a.action), t.full_name, a.reason,
         case when a.status = 'disetujui' and a.expires_at <= now() then 'kedaluwarsa' else a.status end,
         a.created_at, a.decided_at, a.expires_at, ap.full_name
    from public.admin_approvals a
    join public.profiles t on t.id = a.target_user
    left join public.profiles ap on ap.id = a.approver
   where a.requested_by = (select auth.uid()) and public.is_session_valid()
   order by a.created_at desc
   limit 30;
$$;

revoke all on function public.admin_my_approvals() from public, anon;
grant execute on function public.admin_my_approvals() to authenticated;

-- Memutuskan permintaan. Hanya penyetuju yang layak, bukan pemohon, dengan verifikasi kata sandi sendiri yang baru (5 menit).
create function public.admin_decide_approval(p_id uuid, p_approve boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a    public.admin_approvals;
  v_name text;
begin
  select * into v_a from public.admin_approvals a where a.id = p_id for update;

  if v_a.id is null or v_a.status <> 'menunggu' or v_a.created_at <= now() - interval '24 hours' then
    raise exception 'Permintaan tidak ditemukan atau sudah diputuskan.' using errcode = 'P0002';
  end if;
  if not public.is_session_valid() or not public.admin_approver_eligible((select auth.uid()), v_a.requested_by) then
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

  v_name := (select p.full_name from public.profiles p where p.id = v_a.target_user);

  perform public.notify_request(array[v_a.requested_by],
    case when p_approve then 'Permintaan persetujuan untuk ' || public.action_label(v_a.action) || ' disetujui. Berlaku 30 menit.'
         else 'Permintaan persetujuan untuk ' || public.action_label(v_a.action) || ' ditolak.' end);

  perform public.write_audit(case when p_approve then 'Setujui' else 'Tolak' end, 'Pengguna', v_name,
    'Permintaan ' || public.action_label(v_a.action) || case when p_approve then ' disetujui.' else ' ditolak.' end);
end;
$$;

revoke all on function public.admin_decide_approval(uuid, boolean) from public, anon;
grant execute on function public.admin_decide_approval(uuid, boolean) to authenticated;

-- Fungsi yang kini mensyaratkan persetujuan bila sasarannya Super Admin.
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

  if not p_active and (select p.role from public.profiles p where p.id = p_user) = 'super_admin' then
    perform public.require_admin_approval('nonaktifkan_akun', p_user);
  end if;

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

  if v_role = 'super_admin' then
    perform public.require_admin_approval('hapus_akun', p_user);
  end if;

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
    perform public.require_admin_approval('cabut_super_admin', p_user);
  end if;

  update public.profiles set role = v_new where id = p_user;

  perform public.write_audit(
    'Ubah role', 'Pengguna', v_name, 'Role pengguna diubah.',
    jsonb_build_array(jsonb_build_object('field', 'Role', 'before', v_old::text, 'after', v_new::text))
  );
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

  perform public.require_admin_approval('cabut_super_admin', p_user);

  v_name := (select pr.full_name from public.profiles pr where pr.id = p_user);
  v_derived := coalesce(public.derived_account_role(p_user), 'staff');

  delete from public.admin_scopes where user_id = p_user;
  update public.profiles set role = v_derived where id = p_user;

  perform public.write_audit('Cabut Super Admin', 'Pengguna', v_name, 'Cakupan Super Admin dicabut.',
    jsonb_build_array(jsonb_build_object('field', 'Role', 'before', 'super_admin', 'after', v_derived::text)));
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

  if exists (select 1 from public.admin_scopes s where s.user_id = p_user and s.org_node_id <> p_node) then
    perform public.require_admin_approval('ubah_cakupan_admin', p_user);
  end if;

  update public.profiles set role = 'super_admin' where id = p_user and role <> 'super_admin';

  insert into public.admin_scopes (user_id, org_node_id, appointed_by) values (p_user, p_node, (select auth.uid()))
  on conflict (user_id) do update set org_node_id = excluded.org_node_id, appointed_by = excluded.appointed_by;

  perform public.write_audit('Tunjuk Super Admin', 'Pengguna', v_name, 'Ditunjuk sebagai Super Admin untuk ' || v_node.name || '.',
    jsonb_build_array(jsonb_build_object('field', 'Cakupan', 'before', null, 'after', v_node.name)));
end;
$$;

commit;

-- =====================================================================
-- ROLLBACK (manual): jalankan ulang admin_set_user_active, admin_remove_node_admin, admin_set_node_admin dari 20270107000000_scoped_super_admin.sql,
--   admin_delete_user dari 20261114000000_audit_password_delete.sql, admin_set_user_role dari 20270104000000_role_follows_position.sql; lalu
--   begin; drop function public.admin_decide_approval(uuid, boolean), public.admin_my_approvals(), public.admin_pending_approvals(),
--   public.approval_record_reauth(uuid), public.admin_request_approval(text, uuid, text), public.require_admin_approval(text, uuid),
--   public.admin_approver_eligible(uuid, uuid), public.action_label(text); drop table public.admin_reauth, public.admin_approvals; commit;
-- =====================================================================
