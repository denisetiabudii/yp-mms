-- =====================================================================
-- CEO melihat semua rapat (2026-12-15, keputusan pemilik). CEO otomatis dapat MELIHAT setiap rapat yang belum dihapus, termasuk Rahasia, di semua unit,
-- sehingga rapat dan turunannya (notulen, keputusan, tindak lanjut, arsip, pencarian, notifikasi) ikut terlihat. Hak MENGUBAH tidak berubah.
-- Menggantikan aturan lama "CEO tidak otomatis membuka rapat Rahasia". Role lain tidak berubah. Super Admin tetap tidak melihat isi rapat.
-- Prasyarat: 20270113000000.
-- =====================================================================

begin;

create or replace function public.can_view_meeting_ctx(m public.meetings, p_uid uuid, p_wf boolean, p_role text, p_unit_nodes uuid[], p_scope uuid[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_wf, false) and m.deleted_at is null and (
       p_role = 'ceo'
    or m.leader_id = p_uid
    or m.notetaker_id = p_uid
    or exists (select 1 from public.meeting_participants mp where mp.meeting_id = m.id and mp.user_id = p_uid)
    or exists (select 1 from public.meeting_access ma where ma.meeting_id = m.id and ma.user_id = p_uid)
    or exists (select 1 from public.temp_access ta where ta.meeting_id = m.id and ta.requester_id = p_uid and ta.status = 'approved' and ta.expires_at > now())
    -- Hak turun ke anak, tidak naik ke induk: Umum terlihat oleh yang bertugas di node rapat atau di node induknya (penugasan di atasnya; cakupan menurun),
    -- atau di node yang disertakan rapat (scope_nodes). Anak tidak melihat rapat milik induknya kecuali disertakan.
    or (m.classification = 'umum' and (m.org_node_id = any (p_unit_nodes) or m.scope_nodes && p_unit_nodes))
    or (m.classification = 'internal' and p_role in ('ceo', 'direktur_unit', 'manager', 'kepala_divisi') and (m.org_node_id = any (p_scope) or m.scope_nodes && p_scope))
    -- Penanggung jawab rapat (setara can_manage_access; validasi sesi sudah tercakup p_wf).
    or exists (select 1 from public.meeting_managers mm where mm.meeting_id = m.id and mm.user_id = p_uid and public.is_eligible_manager(mm.user_id, m.org_node_id))
  );
$$;

commit;

-- =====================================================================
-- ROLLBACK (manual): kembalikan definisi can_view_meeting_ctx di 20270113000000_meeting_scope_nodes.sql.
-- =====================================================================
