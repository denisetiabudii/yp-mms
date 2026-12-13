-- =====================================================================
-- Perbaikan hasil pemeriksaan 2026-12-13:
--  * Usulan "hapus akun" di unit yang punya Super Admin sendiri tidak dapat dilaksanakan siapa pun (hapus hanya untuk Super Admin Grup).
--  * Permintaan yang sudah lewat masanya masih tertulis "menunggu" pada daftar pemohon.
-- =====================================================================

begin;

create or replace function public.admin_delete_user(p_user uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email    text;
  v_name     text;
  v_role     public.app_role;
  v_open     text;
  v_archived boolean := false;
begin
  -- Super Admin Grup, atau Super Admin Unit yang melaksanakan usulan hapus yang sudah disetujui CEO untuk akun di unitnya.
  if not (public.is_super_admin() or (public.can_admin_user(p_user) and exists (
            select 1 from public.admin_approvals a where a.for_admins and a.action = 'hapus_akun' and a.target_user = p_user
               and a.status = 'disetujui' and a.expires_at > now() and (select auth.uid()) = any (public.approval_executors(a.scope_nodes))))) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  if p_user = (select auth.uid()) then
    raise exception 'Anda tidak dapat menghapus akun sendiri.';
  end if;

  select u.email::text into v_email from auth.users u where u.id = p_user;
  select p.full_name, p.role into v_name, v_role from public.profiles p where p.id = p_user and p.archived_at is null;

  if v_name is null then
    raise exception 'Pengguna tidak ditemukan.';
  end if;

  -- Diperiksa sebelum persetujuan agar persetujuan tidak terpakai sia-sia.
  select string_agg(w.total || ' ' || w.kind, ', ') into v_open from public.account_open_work(p_user) w;
  if v_open is not null then
    raise exception 'Selesaikan atau serahkan dulu: %.', v_open using errcode = 'YP409';
  end if;

  perform public.require_admin_approval('hapus_akun', jsonb_build_object('user', p_user));

  begin
    delete from auth.users where id = p_user;
  exception when foreign_key_violation or restrict_violation then
    v_archived := true;
  end;

  if v_archived then
    update public.profiles set is_active = false, archived_at = now() where id = p_user;
    delete from public.user_assignments where user_id = p_user;
    delete from public.admin_scopes where user_id = p_user;
    delete from public.audit_viewers where user_id = p_user;
    delete from public.approval_delegates where user_id = p_user;
    delete from public.approval_unit_delegates where user_id = p_user;
    delete from public.meeting_access where user_id = p_user;
    update auth.users set email = 'arsip+' || p_user::text || '@arsip.invalid', encrypted_password = '' where id = p_user;
    -- Tabel milik layanan masuk (tidak ada di lingkungan uji): hapus identitas dan sesi agar email lama bebas.
    if to_regclass('auth.identities') is not null then
      execute 'delete from auth.identities where user_id = $1' using p_user;
    end if;
    delete from auth.sessions where user_id = p_user;
  end if;

  perform public.write_audit(
    'Hapus', 'Pengguna', v_name,
    case when v_archived then 'Akun diarsipkan (riwayat dipertahankan): ' else 'Akun dihapus permanen: ' end || coalesce(v_email, '(tanpa email)'),
    jsonb_build_array(
      jsonb_build_object('field', 'Email', 'before', v_email),
      jsonb_build_object('field', 'Role',  'before', v_role::text)
    )
  );

  return v_archived;
end;
$$;

create or replace function public.admin_my_approvals()
returns table (id uuid, action text, action_label text, target_name text, reason text, status text, created_at timestamptz, decided_at timestamptz, expires_at timestamptz, approver_name text, summary text)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.action, public.action_label(a.action), coalesce(t.full_name, '—'), a.reason,
         case when a.status = 'disetujui' and a.expires_at <= now() then 'kedaluwarsa'
              when a.status = 'menunggu' and a.created_at <= now() - (case when a.for_admins then interval '7 days'
                     when a.emergency_at is not null then interval '72 hours' else interval '24 hours' end) then 'kedaluwarsa'
              else a.status end,
         a.created_at, a.decided_at, a.expires_at, ap.full_name, a.summary
    from public.admin_approvals a
    left join public.profiles t on t.id = a.target_user
    left join public.profiles ap on ap.id = a.approver
   where a.requested_by = (select auth.uid()) and public.is_session_valid()
   order by a.created_at desc
   limit 30;
$$;

commit;

-- =====================================================================
-- ROLLBACK (manual): jalankan ulang admin_delete_user (20270124000000) dan admin_my_approvals (20270109000000).
-- =====================================================================
