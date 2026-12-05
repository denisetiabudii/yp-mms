-- =====================================================================
-- YP-MMS — akun nonaktif atau sesi yang dicabut tidak lagi membaca data dengan token lama
-- Prasyarat: is_session_valid() (20261111000200).
--
-- Sebelumnya struktur organisasi, jabatan, pengaturan, dan penugasan sendiri terbaca oleh token apa pun yang masih
-- berlaku, dan pemilik token dapat mengubah nama profilnya, walau akunnya sudah dinonaktifkan. Kini semuanya
-- mensyaratkan sesi yang sah. Profil sendiri TETAP dapat dibaca: layar masuk memerlukannya untuk menjelaskan bahwa
-- akun dinonaktifkan. Hanya mengubah kebijakan; tidak ada tabel atau data yang berubah.
-- =====================================================================

begin;

alter policy "org_nodes_select" on public.org_nodes using ((select public.is_session_valid()));
alter policy "positions_select" on public.positions using ((select public.is_session_valid()));
alter policy "settings_select" on public.app_settings using ((select public.is_session_valid()));
alter policy "assignments_select_own" on public.user_assignments
  using ((select auth.uid()) = user_id and (select public.is_session_valid()));
alter policy "profiles_update_own" on public.profiles
  using ((select auth.uid()) = id and (select public.is_session_valid()))
  with check ((select auth.uid()) = id and (select public.is_session_valid()));

commit;

-- =====================================================================
-- ROLLBACK MANUAL (hanya bila diminta): kembalikan using (true) pada tiga kebijakan pertama dan hapus syarat
-- is_session_valid() pada dua lainnya.
-- =====================================================================
