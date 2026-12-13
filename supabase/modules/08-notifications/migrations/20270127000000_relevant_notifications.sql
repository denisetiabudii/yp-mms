-- =====================================================================
-- Notifikasi yang tidak lagi sesuai hak penerimanya (temuan pemeriksaan 2026-12-13). Notifikasi "menunggu tindakan Anda" (jenis akses) hanya
-- tampil selama penerimanya MASIH dapat bertindak: diperiksa setiap kali dibaca, sehingga hilang begitu permintaannya diputuskan atau kedaluwarsa,
-- wewenang penerimanya dicabut, atau urusannya selesai. Sisa lama yang sudah tidak relevan dihapus sekali; riwayatnya tetap ada di Audit Log.
-- Notifikasi hasil (disetujui, ditolak, dicabut) dan notifikasi rapat/tugas tidak diubah.
-- =====================================================================

begin;

create function public.notice_relevant(p_recipient uuid, p_message text, p_links jsonb)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    -- Penyetuju: masih ada permintaan yang dimaksud, masih menunggu, dan penerima masih berwenang memutuskannya.
    when p_message like 'Ada permintaan persetujuan %' then exists (
      select 1 from public.admin_approvals a
       where a.status = 'menunggu'
         and a.created_at > now() - (case when a.for_admins then interval '7 days' else interval '24 hours' end)
         and (p_links @> jsonb_build_array(jsonb_build_object('href', '/persetujuan-admin/' || a.id::text))
              or (jsonb_array_length(p_links) = 0 and p_message = 'Ada permintaan persetujuan yang menunggu keputusan Anda: ' || left(a.summary, 200)))
         and public.admin_approver_eligible(p_recipient, a.requested_by, a.scope_nodes, a.ceo_only, public.approval_owner(a.action, a.args)))
    -- Pelaksana usulan: belum dilaksanakan, belum kedaluwarsa, dan penerima masih pelaksananya.
    when p_message like 'Permintaan persetujuan disetujui CEO dan menunggu Anda laksanakan%' then exists (
      select 1 from public.admin_approvals a
       where a.for_admins and a.status = 'disetujui' and a.expires_at > now()
         and p_links @> jsonb_build_array(jsonb_build_object('href', '/persetujuan-admin/' || a.id::text))
         and p_recipient = any (public.approval_executors(a.scope_nodes)))
    when p_message like 'Ada permintaan akses sementara %' then
      exists (select 1 from public.temp_access t where t.status = 'requested')
      and exists (select 1 from public.profiles p where p.id = p_recipient and p.role = 'super_admin' and p.is_active)
    when p_message like 'Penanggung jawab utama %' then
      exists (select 1 from public.profiles p where p.id = p_recipient and p.role = 'super_admin' and p.is_active)
      and exists (select 1 from public.meetings m where m.deleted_at is null and m.status <> 'dibatalkan' and public.meeting_needs_coordination(m.id))
    when p_message like 'Anda ditunjuk sebagai wakil %' then
      exists (select 1 from public.approval_delegates d where d.user_id = p_recipient)
      or exists (select 1 from public.approval_unit_delegates d where d.user_id = p_recipient and public.unit_approver_eligible(d.user_id, d.org_node_id))
    else true
  end;
$$;

-- Dipakai kebijakan baris: hanya untuk notifikasi milik sendiri, sehingga tidak dapat dipakai menyelidiki wewenang akun lain.
create function public.my_notice_relevant(p_message text, p_links jsonb)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.notice_relevant((select auth.uid()), p_message, p_links);
$$;

revoke all on function public.notice_relevant(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.my_notice_relevant(text, jsonb) from public, anon;
grant execute on function public.my_notice_relevant(text, jsonb) to authenticated;

alter policy "notifications_select_own" on public.notifications using (
  recipient_id = (select auth.uid())
  and case
        when entity_type = 'akses' then public.my_notice_relevant(message, links)
        when action_id is not null then exists (select 1 from public.action_items a where a.id = notifications.action_id)
        else exists (select 1 from public.meetings m where m.id = notifications.meeting_id)
      end
);

delete from public.notifications n where n.entity_type = 'akses' and not public.notice_relevant(n.recipient_id, n.message, n.links);

commit;

-- =====================================================================
-- ROLLBACK (manual): begin; alter policy "notifications_select_own" on public.notifications using (recipient_id = (select auth.uid()) and case
--   when entity_type = 'akses' then true when action_id is not null then exists (select 1 from public.action_items a where a.id = notifications.action_id)
--   else exists (select 1 from public.meetings m where m.id = notifications.meeting_id) end);
--   drop function public.my_notice_relevant(text, jsonb), public.notice_relevant(uuid, text, jsonb); commit;
--   Notifikasi yang sudah dihapus tidak dipulihkan.
-- =====================================================================
