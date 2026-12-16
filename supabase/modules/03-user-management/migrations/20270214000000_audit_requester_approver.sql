-- =====================================================================
-- Audit Log menyebut pengaju dan penyetuju (2026-12-16). Untuk tindakan yang perlu persetujuan: (1) catatan "Setujui" dan "Tolak" memuat pengaju dan penyetuju/
-- penolaknya; (2) saat tindakan yang disetujui DIJALANKAN (juga lewat izin di muka CEO atau jalur darurat), setiap baris audit tindakan itu mendapat
-- keterangan "[Pengaju: … · Penyetuju: …]" supaya pertanggungjawabannya terbaca di satu baris. Konteksnya hanya berlaku selama satu transaksi.
-- Prasyarat: 20270213000000.
-- =====================================================================

begin;

-- Pemicu audit yang sama (20261211000000), ditambah keterangan persetujuan pada ringkasan.
create or replace function public.audit_logs_enrich()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ctx text := nullif(current_setting('yp.approval_ctx', true), '');
begin
  new.actor_role := (select p.role from public.profiles p where p.id = new.actor_id);

  new.entity_id := coalesce(
    new.entity_id,
    (select c ->> 'after' from jsonb_array_elements(case when jsonb_typeof(new.changes) = 'array' then new.changes else '[]'::jsonb end) c
      where c ->> 'field' like 'ID %' limit 1),
    nullif(current_setting('yp.audit_entity', true), ''));
  new.reason := coalesce(new.reason, nullif(current_setting('yp.audit_reason', true), ''));
  perform set_config('yp.audit_reason', '', true);

  if v_ctx is not null and position('Pengaju:' in coalesce(new.summary, '')) = 0 then
    new.summary := coalesce(new.summary, '') || ' [' || v_ctx || ']';
  end if;

  new.source := public.audit_request_context();

  return new;
end;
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
  v_me   text := (select p.full_name from public.profiles p where p.id = (select auth.uid()));
  v_who2 text;
  v_req  text;
  v_at   timestamptz;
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
    select rq.full_name, ap.full_name, a.decided_at into v_req, v_who2, v_at
      from public.admin_approvals a left join public.profiles rq on rq.id = a.requested_by left join public.profiles ap on ap.id = a.approver where a.id = v_id;
    perform set_config('yp.approval_ctx', 'Pengaju: ' || coalesce(v_req, v_me, '?') || ' · Penyetuju: ' || coalesce(v_who2, '?') || ' (' || to_char(v_at at time zone 'Asia/Jakarta', 'DD-MM-YYYY HH24.MI') || ' WIB)', true);
    update public.admin_approvals set status = 'dipakai', used_at = now() where id = v_id
      returning (select p.full_name from public.profiles p where p.id = approver) into v_who;
    perform public.write_audit('Gunakan persetujuan', 'Persetujuan', d.summary, 'Persetujuan ' || coalesce(v_who, 'pihak berwenang') || ' dipakai.');
    return;
  end if;

  if public.admin_grant_covers(v_uid, public.approval_category(p_action, d.args, d.target_user), d.scope_nodes) then
    select pr.full_name into v_who2 from public.admin_grants g join public.profiles pr on pr.id = g.granted_by
     where g.grantee = v_uid and g.revoked_at is null and g.expires_at > now() order by g.created_at desc limit 1;
    perform set_config('yp.approval_ctx', 'Pengaju: ' || coalesce(v_me, '?') || ' · Penyetuju: ' || coalesce(v_who2, 'CEO') || ' (izin di muka)', true);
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
    perform set_config('yp.approval_ctx', 'Pengaju: ' || coalesce(v_me, '?') || ' · Penyetuju: tidak ada (jalur darurat setelah 24 jam)', true);
    update public.admin_approvals set status = 'dipakai', used_at = now() where id = v_id;
    perform public.write_audit('Jalur darurat', 'Persetujuan', d.summary, 'Dijalankan tanpa penyetuju setelah menunggu 24 jam (tidak ada CEO, wakil, atau Super Admin Grup lain).');
    return;
  end if;

  -- detail memuat tindakan dan argumen ASLI agar aplikasi dapat mengajukan permintaan yang tepat secara otomatis.
  raise exception 'Tindakan ini perlu persetujuan CEO. Permintaan diajukan otomatis atau dapat diajukan di halaman Persetujuan Administrasi.'
    using errcode = 'YP403', detail = jsonb_build_object('action', p_action, 'args', p_args)::text;
end;
$$;

create or replace function public.approval_decide_one(p_id uuid, p_approve boolean, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a    public.admin_approvals;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_by   text := (select p.full_name from public.profiles p where p.id = (select auth.uid()));
  v_requester text;
begin
  if not p_approve and (v_note is null or char_length(v_note) < 5 or char_length(v_note) > 1000) then
    raise exception 'Alasan penolakan minimal 5 karakter.' using errcode = '22023';
  end if;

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
         decision_note = case when not p_approve then v_note end,
         expires_at = case when p_approve then now() + case when v_a.for_admins then interval '7 days' else interval '30 minutes' end end
   where id = p_id;

  perform public.notify_links(array[v_a.requested_by],
    public.approval_title(case when p_approve then 'Disetujui' else 'Ditolak' end, v_a.action, v_a.scope_nodes),
    case when not p_approve then 'Permintaan persetujuan ditolak oleh ' || coalesce(v_by, 'pihak berwenang') || ': '
         when v_a.for_admins then 'Permintaan persetujuan disetujui oleh ' || coalesce(v_by, 'pihak berwenang') || ' dan diteruskan ke Super Admin: '
         else 'Permintaan persetujuan disetujui oleh ' || coalesce(v_by, 'pihak berwenang') || ' (berlaku 30 menit): ' end || left(v_a.summary, 200) || case when not p_approve then '. Alasan: ' || v_note else '' end,
    jsonb_build_array(public.approval_link(v_a.id, v_a.action, v_a.scope_nodes)));

  if p_approve and v_a.for_admins then
    perform public.notify_links(public.approval_executors(v_a.scope_nodes),
      public.approval_title('Laksanakan', v_a.action, v_a.scope_nodes),
      'Permintaan persetujuan disetujui CEO dan menunggu Anda laksanakan (7 hari): ' || left(v_a.summary, 200),
      jsonb_build_array(public.approval_link(v_a.id, v_a.action, v_a.scope_nodes)));
  end if;

  select p.full_name into v_requester from public.profiles p where p.id = v_a.requested_by;
  perform public.write_audit(case when p_approve then 'Setujui' else 'Tolak' end, 'Persetujuan', v_a.summary,
    'Pengaju: ' || coalesce(v_requester, '?') || ' · ' || case when p_approve then 'Penyetuju: ' else 'Penolak: ' end || coalesce(v_by, '?') || case when p_approve then '.' else '. Alasan: ' || v_note end);
end;
$$;

commit;

-- =====================================================================
-- ROLLBACK (manual): jalankan ulang audit_logs_enrich (20261211000000), require_admin_approval (20270125000000), dan approval_decide_one 3 argumen (20270213000000).
-- =====================================================================
