-- Konteks sesi dalam satu panggilan (2026-12-16).
-- Uji beban menunjukkan satu halaman memicu sekitar 22 kueri, dan sepertiganya hanya untuk mengetahui "siapa ini dan boleh apa":
-- profil, my_password_set, is_session_valid, admin_scopes, is_auditor, is_unit_approver, dan cek penugasan, dijalankan sendiri-sendiri
-- oleh getSessionState dan getFeatureAccess. Fungsi ini mengembalikan semuanya sekaligus.
--
-- Tidak mengubah aturan apa pun: hasilnya persis jawaban fungsi-fungsi yang sudah ada, dibaca dengan hak pemanggil (RLS tetap berlaku
-- untuk baris profil, admin_scopes, org_nodes, dan user_assignments). Pemeriksaan bersyarat peran tetap bersyarat di sini:
--   * is_auditor()        hanya untuk selain Super Admin,
--   * is_unit_approver()  hanya untuk Manager dan Kepala Divisi,
--   * admin_scope         hanya untuk Super Admin.
-- Aplikasi memakai fungsi ini bila ada dan kembali ke kueri lama bila belum diterapkan atau gagal, jadi urutan pemasangan tidak penting.
--
-- Prasyarat: 20270216000000 (dan fungsi my_password_set, is_session_valid, is_auditor, is_unit_approver, tabel admin_scopes).

create or replace function public.session_context()
returns jsonb
language sql
stable
set search_path = ''
as $$
  with me as (
    select p.full_name, p.role::text as role, p.is_active
      from public.profiles p
     where p.id = (select auth.uid())
  )
  select jsonb_build_object(
    'profile', (select to_jsonb(me) from me),
    'password_set', public.my_password_set(),
    'session_valid', public.is_session_valid(),
    'admin_scope', (
      select jsonb_build_object('node_id', s.org_node_id, 'node_name', n.name)
        from public.admin_scopes s
        left join public.org_nodes n on n.id = s.org_node_id
       where s.user_id = (select auth.uid())
         and (select me.role from me) = 'super_admin'
    ),
    'auditor', case when (select me.role from me) is distinct from 'super_admin' then public.is_auditor() end,
    'unit_approver', case when (select me.role from me) in ('manager', 'kepala_divisi') then public.is_unit_approver() end,
    'has_assignment', exists (select 1 from public.user_assignments a where a.user_id = (select auth.uid()))
  );
$$;

revoke all on function public.session_context() from public, anon;
grant execute on function public.session_context() to authenticated;

-- ROLLBACK (manual): hapus fungsi public.session_context(); aplikasi otomatis kembali ke kueri terpisah.
