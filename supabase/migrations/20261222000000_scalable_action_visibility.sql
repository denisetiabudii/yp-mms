-- =====================================================================
-- YP-MMS — visibilitas tindak lanjut dan notifikasi yang skalabel (PRD §9 Kinerja; lanjutan 20261221000000)
-- Prasyarat: 20261221000000 (visibilitas rapat skalabel), 20261216000000 (lampiran), 20261219000000 (notifikasi terjadwal).
--
-- Masalah yang sama dengan rapat: kebijakan action_items, action_supporters, action_updates, notifications, dan cabang tugas pada
-- attachments memanggil can_view_action()/can_view_meeting() PER BARIS, dan setiap pemanggilan memvalidasi sesi berkali-kali.
--
-- Perbaikan (aturan akses TIDAK berubah):
--   * Kebijakan action_items memakai konteks yang dihitung SEKALI per pernyataan (status alur kerja, role, dan himpunan orang dalam
--     cakupan untuk instruksi langsung). Cabang "tugas dari rapat yang boleh dilihat" memeriksa rapat induk lewat RLS meetings.
--   * Tabel anak (pendukung, pembaruan) dan notifikasi memeriksa keberadaan induknya lewat RLS induk (pencarian kunci utama).
--   * can_view_action(uuid) tetap ada dengan makna sama (dipakai fungsi lain).
-- Kesetaraan dibuktikan oleh tests/db/action-visibility-equivalence.test.ts (definisi lama vs fungsi baru vs baris RLS).
-- =====================================================================

begin;

-- Orang yang penugasannya berada dalam cakupan organisasi pemanggil (padanan in_my_scope(orang), dihitung sekali per pernyataan).
create function public.my_scope_people()
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array(select distinct ua.user_id from public.user_assignments ua where ua.org_node_id in (select public.my_org_scope())), '{}');
$$;

revoke all on function public.my_scope_people() from public, anon;
grant execute on function public.my_scope_people() to authenticated;

-- Pendukung tugas (tanpa RLS; dipakai kebijakan agar tidak memanggil kebijakan pendukung secara berulang).
create function public.is_action_supporter(p_action uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.action_supporters s where s.action_id = p_action and s.user_id = p_user);
$$;

revoke all on function public.is_action_supporter(uuid, uuid) from public, anon;
grant execute on function public.is_action_supporter(uuid, uuid) to authenticated;

-- Fungsi tunggal tetap bermakna sama dengan definisi 20261206000000.
create or replace function public.can_view_action(p_action uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_workflow_user() and exists (
    select 1 from public.action_items a
     where a.id = p_action
       and (a.pic_id = (select auth.uid()) or a.verifier_id = (select auth.uid()) or a.created_by = (select auth.uid())
            or public.is_action_supporter(a.id, (select auth.uid()))
            or (a.meeting_id is not null and public.can_view_meeting(a.meeting_id))
            or (a.meeting_id is null and public.my_role() in ('ceo', 'direktur_unit') and a.pic_id = any (public.my_scope_people())))
  );
$$;

alter policy "action_items_select" on public.action_items
  using ((select public.is_workflow_user())
         and (pic_id = (select auth.uid()) or verifier_id = (select auth.uid()) or created_by = (select auth.uid())
              or public.is_action_supporter(id, (select auth.uid()))
              or (meeting_id is not null and exists (select 1 from public.meetings m where m.id = action_items.meeting_id))
              or (meeting_id is null and (select public.my_role()::text) in ('ceo', 'direktur_unit') and pic_id = any (coalesce((select public.my_scope_people()), '{}'::uuid[])))));

alter policy "action_supporters_select" on public.action_supporters using (exists (select 1 from public.action_items a where a.id = action_supporters.action_id));
alter policy "action_updates_select" on public.action_updates using (exists (select 1 from public.action_items a where a.id = action_updates.action_id));

alter policy "notifications_select_own" on public.notifications
  using (recipient_id = (select auth.uid())
         and case when action_id is not null then exists (select 1 from public.action_items a where a.id = notifications.action_id)
                  else exists (select 1 from public.meetings m where m.id = notifications.meeting_id) end);

alter policy "attachments_select" on public.attachments
  using (deleted_at is null
         and ((meeting_id is not null and exists (select 1 from public.meetings m where m.id = attachments.meeting_id))
              or (action_id is not null and exists (select 1 from public.action_items a where a.id = attachments.action_id))));

commit;

-- =====================================================================
-- ROLLBACK MANUAL: kembalikan kebijakan action_items/action_supporters/action_updates ke using (public.can_view_action(<kolom>)),
--   notifications_select_own seperti 20261202000000, attachments_select seperti 20261221000000; jalankan ulang can_view_action dari
--   20261206000000; drop function public.is_action_supporter(uuid, uuid), public.my_scope_people().
-- =====================================================================
