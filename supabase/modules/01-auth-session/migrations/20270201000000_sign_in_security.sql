-- =====================================================================
-- Keamanan masuk (2026-12-14). Tiga penegakan di database, bukan hanya di halaman:
--  1. Verifikasi 2 langkah (authenticator): akun yang punya faktor terverifikasi tidak membaca apa pun sampai kodenya dimasukkan.
--  2. Akun hasil daftar sendiri (pendaftaran umum atau Google tanpa undangan) tidak pernah sah, walau pendaftaran di layanan masuk terbuka.
--  3. Tautan rapat harus http/https.
-- Prasyarat: 20270122000000 (is_session_valid), 20261211000000.
-- =====================================================================

begin;

create or replace function public.is_session_valid()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select p.is_active
         -- Gagal-tertutup: sesi harus dikenal dan waktu mulainya sah.
         and s.id is not null
         and s.started is not null
         -- Perubahan profil oleh admin (termasuk nonaktif lalu aktif lagi) memutus semua sesi sebelumnya.
         and (p.session_revoked_at is null
              or s.started > floor(extract(epoch from p.session_revoked_at))::bigint)
         -- Batas umur sesi (jam sejak masuk, bukan sejak token diperbarui): sesudahnya wajib masuk lagi (migrasi 20270105000000).
         and extract(epoch from now()) - s.started <= public.session_max_hours() * 3600
         -- Akun undangan yang belum membuat kata sandinya sendiri (migrasi 20270122000000).
         and not exists (select 1 from public.account_password_pending w where w.user_id = p.id)
         -- Verifikasi 2 langkah: faktor terverifikasi mewajibkan sesi tingkat aal2.
         and (coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
              or not exists (select 1 from auth.mfa_factors f where f.user_id = p.id and f.status::text = 'verified'))
         -- Akun yang dibuat sendiri (bukan undangan atau buatan administrator) tidak pernah sah.
         and not exists (
           select 1 from auth.users u
            where u.id = p.id
              and u.invited_at is null
              and (u.confirmation_sent_at is not null or coalesce(u.raw_app_meta_data ->> 'provider', 'email') <> 'email')
         )
         -- Sesi yang sudah keluar.
         and not exists (select 1 from public.ended_sessions e where e.session_id = s.id)
         -- Dikeluarkan oleh "keluar dari perangkat lain".
         and not exists (
           select 1 from public.session_cutoffs c
            where c.user_id = p.id
              and c.kept_session is distinct from s.id
              and s.started <= floor(extract(epoch from c.others_before))::bigint
         )
      from public.profiles p
     cross join (select public.session_claim_id() as id, public.session_started_at() as started) as s
      where p.id = (select auth.uid())
    ),
    false
  );
$$;

-- Benar hanya bila satu-satunya langkah yang tersisa adalah memasukkan kode (dipakai untuk mengarahkan halaman).
create function public.my_mfa_pending()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2'
     and exists (select 1 from auth.mfa_factors f where f.user_id = (select auth.uid()) and f.status::text = 'verified');
$$;

revoke all on function public.my_mfa_pending() from public, anon;
grant execute on function public.my_mfa_pending() to authenticated;

create function public.audit_mfa(p_event text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  if not public.is_session_valid() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if p_event is null or p_event not in ('aktif', 'mati') then
    raise exception 'Peristiwa tidak dikenal.' using errcode = '22023';
  end if;

  select p.full_name into v_name from public.profiles p where p.id = (select auth.uid());
  perform set_config('yp.audit_entity', (select auth.uid())::text, true);
  perform public.write_audit(case when p_event = 'aktif' then 'Verifikasi 2 langkah diaktifkan' else 'Verifikasi 2 langkah dimatikan' end, 'Akun', v_name,
    case when p_event = 'aktif' then 'Verifikasi 2 langkah diaktifkan.' else 'Verifikasi 2 langkah dimatikan.' end);
end;
$$;

revoke all on function public.audit_mfa(text) from public, anon;
grant execute on function public.audit_mfa(text) to authenticated;

-- Pengaturan ulang oleh Super Admin Grup (ponsel hilang). Faktornya dihapus server lewat layanan masuk; ini pemeriksa wewenang dan jejaknya.
create function public.admin_log_mfa_reset(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  if not public.is_super_admin() or p_user = (select auth.uid()) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select p.full_name into v_name from public.profiles p where p.id = p_user;
  if v_name is null then
    raise exception 'Akun tidak ditemukan.' using errcode = 'P0002';
  end if;

  perform set_config('yp.audit_entity', p_user::text, true);
  perform public.write_audit('Verifikasi 2 langkah diatur ulang', 'Akun', v_name, 'Verifikasi 2 langkah akun ini dilepas oleh administrator.');
end;
$$;

revoke all on function public.admin_log_mfa_reset(uuid) from public, anon;
grant execute on function public.admin_log_mfa_reset(uuid) to authenticated;

-- NOT VALID: baris lama tidak diperiksa ulang, setiap penulisan baru wajib lolos.
alter table public.meetings add constraint meetings_meeting_url_web check (meeting_url is null or meeting_url ~* '^https?://') not valid;

commit;

-- =====================================================================
-- ROLLBACK (manual): jalankan ulang is_session_valid dari 20270122000000; drop function public.my_mfa_pending(), public.audit_mfa(text),
--   public.admin_log_mfa_reset(uuid); alter table public.meetings drop constraint meetings_meeting_url_web;
-- =====================================================================
