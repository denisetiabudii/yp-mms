-- =====================================================================
-- YP-MMS — visibilitas rapat yang skalabel (PRD §9 Kinerja: halaman memuat cepat; temuan uji volume 2026-12-06)
-- Prasyarat: 20261213000000 (can_view_meeting dengan akses sementara), 20261216000000 (lampiran), 20261217000000 (pencarian).
--
-- Temuan: pada 10.000 rapat, `select count(*) from meetings` memakan ±40 detik (manager) dan ±90 detik (staf) karena kebijakan
-- membaca can_view_meeting(id) PER BARIS dan setiap pemanggilan memvalidasi sesi ±4 kali (±2 ms per validasi). Biaya itu merembet ke
-- setiap tabel anak (peserta, agenda, notulen, dst.) yang kebijakannya juga memanggil fungsi itu per baris.
--
-- Perbaikan (aturan akses TIDAK berubah, hanya cara menghitungnya):
--   * can_view_meeting_ctx(): memutuskan visibilitas satu baris dari konteks pengguna yang sudah dihitung SEKALI per pernyataan
--     (identitas, status alur kerja, role, himpunan unit dan cakupan organisasi). Di dalamnya tidak ada validasi sesi per baris;
--     pemeriksaan sesi dilakukan sekali lewat is_workflow_user() pada konteks. Cabang termurah dievaluasi lebih dulu; pemeriksaan
--     pengelola rapat memakai tabel penanggung jawab langsung (setara can_manage_access, yang hanya menambah validasi sesi).
--   * Kebijakan meetings_select memakai konteks itu (initplan, sekali per pernyataan).
--   * Kebijakan tabel anak memeriksa keberadaan rapat induk melalui RLS meetings (pencarian kunci utama): hasilnya sama dengan
--     can_view_meeting(meeting_id) karena kebijakan meetings adalah satu-satunya jalur baca rapat.
--   * can_view_meeting(uuid) tetap ada (dipakai fungsi dan kebijakan lain) dengan makna yang sama, kini lewat konteks yang sama.
-- Hasil terukur pada 3.000 rapat (kontainer PostgreSQL 17): manager 12,7 dtk -> 0,07 dtk; staf 27,6 dtk -> 2,4 dtk sebelum penyetelan
-- pemeriksaan pengelola (lihat docs). Kesetaraan dibuktikan oleh uji yang membandingkan hasil dengan definisi lama untuk setiap pasangan
-- pengguna-rapat (tests/db/visibility-equivalence.test.ts) dan seluruh uji RLS yang ada.
-- =====================================================================

begin;

-- Semua simpul organisasi yang unit terdekatnya termasuk unit pemanggil (hasil org_node_unit(simpul) in my_unit_ids(), dihitung SEKALI
-- per pernyataan, bukan per baris rapat). Definer: tidak bergantung pada RLS org_nodes; daftar kosong bila sesi tidak sah.
create function public.my_unit_node_ids()
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array(select n.id from public.org_nodes n where public.org_node_unit(n.id) in (select public.my_unit_ids())), '{}');
$$;

revoke all on function public.my_unit_node_ids() from public, anon;
grant execute on function public.my_unit_node_ids() to authenticated;

create function public.can_view_meeting_ctx(m public.meetings, p_uid uuid, p_wf boolean, p_role text, p_unit_nodes uuid[], p_scope uuid[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_wf, false) and m.deleted_at is null and (
       m.leader_id = p_uid
    or m.notetaker_id = p_uid
    or exists (select 1 from public.meeting_participants mp where mp.meeting_id = m.id and mp.user_id = p_uid)
    or exists (select 1 from public.meeting_access ma where ma.meeting_id = m.id and ma.user_id = p_uid)
    or exists (select 1 from public.temp_access ta where ta.meeting_id = m.id and ta.requester_id = p_uid and ta.status = 'approved' and ta.expires_at > now())
    or (m.classification = 'umum' and m.org_node_id = any (p_unit_nodes))
    or (m.classification = 'internal' and p_role in ('ceo', 'direktur_unit', 'manager', 'kepala_divisi') and m.org_node_id = any (p_scope))
    -- Penanggung jawab rapat (setara can_manage_access; validasi sesi sudah tercakup p_wf).
    or exists (select 1 from public.meeting_managers mm where mm.meeting_id = m.id and mm.user_id = p_uid and public.is_eligible_manager(mm.user_id, m.org_node_id))
  );
$$;

revoke all on function public.can_view_meeting_ctx(public.meetings, uuid, boolean, text, uuid[], uuid[]) from public, anon;
grant execute on function public.can_view_meeting_ctx(public.meetings, uuid, boolean, text, uuid[], uuid[]) to authenticated;

-- Makna sama dengan definisi sebelumnya (20261213000000), dihitung lewat konteks yang sama.
create or replace function public.can_view_meeting(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select public.can_view_meeting_ctx(
             m, (select auth.uid()), public.is_workflow_user(), public.my_role()::text,
             public.my_unit_node_ids(), array(select public.my_org_scope()))
      from public.meetings m
     where m.id = p_meeting
  ), false);
$$;

-- Kebijakan baca rapat: konteks dihitung sekali per pernyataan (initplan), bukan per baris.
alter policy "meetings_select" on public.meetings
  using (public.can_view_meeting_ctx(meetings, (select auth.uid()), (select public.is_workflow_user()), (select public.my_role()::text),
                                     (select public.my_unit_node_ids()), (select array(select public.my_org_scope()))));

-- Tabel anak: terlihat bila rapat induknya terlihat (RLS meetings, pencarian kunci utama).
alter policy "meeting_participants_select" on public.meeting_participants using (exists (select 1 from public.meetings m where m.id = meeting_participants.meeting_id));
alter policy "meeting_agendas_select" on public.meeting_agendas using (exists (select 1 from public.meetings m where m.id = meeting_agendas.meeting_id));
alter policy "meeting_change_history_select" on public.meeting_change_history using (exists (select 1 from public.meetings m where m.id = meeting_change_history.meeting_id));
alter policy "meeting_minutes_select" on public.meeting_minutes using (exists (select 1 from public.meetings m where m.id = meeting_minutes.meeting_id));
alter policy "minute_events_select" on public.minute_events using (exists (select 1 from public.meetings m where m.id = minute_events.meeting_id));
alter policy "minute_versions_select" on public.minute_versions using (exists (select 1 from public.meetings m where m.id = minute_versions.meeting_id));
alter policy "action_notes_select" on public.action_notes using (exists (select 1 from public.meetings m where m.id = action_notes.meeting_id));
alter policy "meeting_search_select" on public.meeting_search using (exists (select 1 from public.meetings m where m.id = meeting_search.meeting_id));
alter policy "attachments_select" on public.attachments
  using (deleted_at is null
         and ((meeting_id is not null and exists (select 1 from public.meetings m where m.id = attachments.meeting_id))
              or (action_id is not null and (select public.can_view_action(action_id)))));

commit;

-- =====================================================================
-- ROLLBACK MANUAL: kembalikan kebijakan ke bentuk lama (using (public.can_view_meeting(<kolom>)) pada meetings, meeting_participants,
--   meeting_agendas, action_notes; using ((select public.can_view_meeting(meeting_id))) pada meeting_change_history, meeting_minutes,
--   minute_events, minute_versions, meeting_search; attachments seperti 20261216000000); jalankan ulang can_view_meeting dari
--   20261213000000; drop function public.can_view_meeting_ctx(public.meetings, uuid, boolean, text, uuid[], uuid[]), public.my_unit_node_ids().
-- =====================================================================
