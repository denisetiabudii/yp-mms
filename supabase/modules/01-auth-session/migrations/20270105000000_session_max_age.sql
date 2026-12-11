-- =====================================================================
-- Batas umur sesi: token masuk hanya berlaku beberapa jam sejak waktu masuk (keputusan pemilik 2026-12-11). Sesudahnya semua permintaan
-- ditolak oleh is_session_valid() sehingga pengguna harus masuk lagi, walaupun token diperbarui otomatis. Batas awal 8 jam, dapat diubah
-- Super Admin (1-72 jam) lewat admin_set_session_max_hours(). Kata sandi sendiri dikelola Supabase Auth (hash bcrypt dengan salt acak per
-- akun); aplikasi tidak pernah menyimpan atau mencatat kata sandi.
-- =====================================================================

begin;

insert into public.app_settings (key, value, description)
values ('session_max_hours', '8'::jsonb, 'Batas umur sesi dalam jam sejak masuk; sesudahnya pengguna wajib masuk lagi.')
on conflict (key) do nothing;

create function public.session_max_hours()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select case when jsonb_typeof(s.value) = 'number' and (s.value)::text ~ '^[0-9]+$' and (s.value)::text::integer between 1 and 72
                               then (s.value)::text::integer end
                     from public.app_settings s where s.key = 'session_max_hours'), 8);
$$;

revoke all on function public.session_max_hours() from public, anon, authenticated;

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

create function public.admin_set_session_max_hours(p_hours integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old integer := public.session_max_hours();
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if p_hours is null or p_hours not between 1 and 72 then
    raise exception 'Batas sesi harus 1-72 jam.' using errcode = '22023';
  end if;

  update public.app_settings set value = to_jsonb(p_hours), updated_at = now(), updated_by = (select auth.uid()) where key = 'session_max_hours';
  perform public.write_audit('Ubah', 'Pengaturan', 'Batas umur sesi', 'Batas umur sesi masuk diubah.',
    jsonb_build_array(jsonb_build_object('field', 'Jam', 'before', v_old::text, 'after', p_hours::text)));
end;
$$;

revoke all on function public.admin_set_session_max_hours(integer) from public, anon;
grant execute on function public.admin_set_session_max_hours(integer) to authenticated;

commit;

-- =====================================================================
-- ROLLBACK (manual): jalankan ulang is_session_valid dari 20261128000000_session_revocation.sql, lalu
--   begin; drop function public.admin_set_session_max_hours(integer), public.session_max_hours();
--   delete from public.app_settings where key = 'session_max_hours'; commit;
-- =====================================================================
