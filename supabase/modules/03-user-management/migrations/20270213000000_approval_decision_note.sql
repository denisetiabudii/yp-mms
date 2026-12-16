-- =====================================================================
-- Alasan penolakan dan nama pemutus pada persetujuan admin (2026-12-16). Menolak sebelumnya tanpa alasan, dan notifikasi ke pemohon tidak menyebut siapa yang
-- memutuskan. Kini menolak WAJIB beralasan (minimal 5 karakter), alasan disimpan (decision_note), dan notifikasi menyebut nama penyetuju atau penolak dan alasannya.
-- Fungsi lama (dua argumen) tetap ada tetapi meneruskan tanpa alasan, sehingga menolak lewat jalur lama ditolak database.
-- Prasyarat: 20270125000000.
-- =====================================================================

begin;

alter table public.admin_approvals add column decision_note text check (decision_note is null or char_length(decision_note) <= 1000);

create function public.approval_decide_one(p_id uuid, p_approve boolean, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a    public.admin_approvals;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_by   text := (select p.full_name from public.profiles p where p.id = (select auth.uid()));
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

  perform public.write_audit(case when p_approve then 'Setujui' else 'Tolak' end, 'Persetujuan', v_a.summary,
    'Permintaan ' || case when p_approve then 'disetujui.' else 'ditolak. Alasan: ' || v_note end);
end;
$$;

revoke all on function public.approval_decide_one(uuid, boolean, text) from public, anon, authenticated;

create or replace function public.approval_decide_one(p_id uuid, p_approve boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.approval_decide_one(p_id, p_approve, null);
end;
$$;

create function public.admin_decide_approval(p_id uuid, p_approve boolean, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.approval_decide_one(p_id, p_approve, p_note);
  delete from public.admin_reauth where user_id = (select auth.uid()); -- sekali pakai
end;
$$;

revoke all on function public.admin_decide_approval(uuid, boolean, text) from public, anon;
grant execute on function public.admin_decide_approval(uuid, boolean, text) to authenticated;

create or replace function public.admin_decide_approval(p_id uuid, p_approve boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.admin_decide_approval(p_id, p_approve, null);
end;
$$;

create function public.admin_decide_approvals(p_ids uuid[], p_approve boolean, p_note text)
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
    perform public.approval_decide_one(v_id, p_approve, p_note);
    v_count := v_count + 1;
  end loop;
  delete from public.admin_reauth where user_id = (select auth.uid());
  return v_count;
end;
$$;

revoke all on function public.admin_decide_approvals(uuid[], boolean, text) from public, anon;
grant execute on function public.admin_decide_approvals(uuid[], boolean, text) to authenticated;

create or replace function public.admin_decide_approvals(p_ids uuid[], p_approve boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
begin
  return public.admin_decide_approvals(p_ids, p_approve, null);
end;
$$;

commit;

-- =====================================================================
-- ROLLBACK (manual): drop function public.admin_decide_approvals(uuid[], boolean, text), public.admin_decide_approval(uuid, boolean, text),
--   public.approval_decide_one(uuid, boolean, text); alter table public.admin_approvals drop column decision_note;
--   lalu jalankan ulang tiga fungsi dua-argumen dari 20270125000000_ceo_approval_and_unit_proposals.sql.
-- =====================================================================
