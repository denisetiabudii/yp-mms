-- =====================================================================
-- YP-MMS — model pelaku audit: pengguna sebenarnya, bukan peran (PRD 15.3)
-- Prasyarat: konteks permintaan bertanda tangan (20261211000000).
--
-- Yang sudah benar dan tidak berubah: `actor_id` = auth.uid() (ID pengguna yang tidak berubah) dan `actor_name` = nama pengguna
-- saat peristiwa. Peran (`actor_role`) hanya keterangan konteks.
--
-- Yang ditambahkan:
--   * `actor_email`    : email pelaku SAAT peristiwa (salinan; perubahan email kemudian tidak menulis ulang sejarah).
--   * `target_user_id` : akun yang terkena peristiwa (mis. akun yang diubah Super Admin). Pelaku dan target dipisahkan.
--   * `initiator`      : 'user' (pelaku terautentikasi) atau 'system' (proses otomatis, tanpa pengguna).
--   * `outcome`        : hasil peristiwa (mis. 'berhasil', 'gagal').
--   * `session_ref`    : rujukan korelasi sesi yang aman (potongan hash; bukan ID sesi, bukan token).
-- Semua nilai diturunkan di basis data dari sesi yang terautentikasi; tidak ada nilai kiriman klien yang dipercaya.
-- Baris lama TIDAK diubah (audit hanya-tambah): kolom baru kosong pada baris itu dan tampilan menandainya "tidak tercatat".
--
-- Peristiwa keamanan (FR-016): `audit_security_event` mencatat masuk gagal (dengan kategori aman), sandi diatur/direset/diubah,
-- sesi berakhir, dan sesi dicabut. Kejadian kembar (beberapa tab, ulang) dalam 10 detik dicatat sekali.
-- =====================================================================

begin;

alter table public.audit_logs
  add column actor_email    text,
  add column target_user_id uuid,
  add column initiator      text check (initiator in ('user', 'system')),
  add column outcome        text check (outcome in ('berhasil', 'gagal')),
  add column session_ref    text;

create index audit_logs_actor_idx on public.audit_logs (actor_id, at desc);
create index audit_logs_target_idx on public.audit_logs (target_user_id, at desc) where target_user_id is not null;

create or replace function public.audit_logs_enrich()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session text := (select public.session_claim_id());
begin
  new.actor_role := coalesce(new.actor_role, (select p.role from public.profiles p where p.id = new.actor_id));
  new.actor_email := coalesce(new.actor_email, (select u.email::text from auth.users u where u.id = new.actor_id));
  new.initiator := coalesce(new.initiator, case when new.actor_id is null then 'system' else 'user' end);

  new.entity_id := coalesce(
    new.entity_id,
    (select c ->> 'after' from jsonb_array_elements(case when jsonb_typeof(new.changes) = 'array' then new.changes else '[]'::jsonb end) c
      where c ->> 'field' like 'ID %' limit 1),
    nullif(current_setting('yp.audit_entity', true), ''));

  -- Target akun: objek bertipe akun/pengguna yang ID-nya diketahui.
  new.target_user_id := coalesce(
    new.target_user_id,
    case when new.object_type in ('Pengguna', 'Akun') and new.entity_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then new.entity_id::uuid end);

  -- Rujukan sesi: hash terpotong, hanya untuk mengaitkan peristiwa satu sesi tanpa membuka ID sesi.
  new.session_ref := coalesce(new.session_ref, case when v_session is not null then left(encode(sha256(convert_to(v_session, 'UTF8')), 'hex'), 12) end);

  new.reason := coalesce(new.reason, nullif(current_setting('yp.audit_reason', true), ''));
  perform set_config('yp.audit_reason', '', true);
  new.source := public.audit_request_context();

  return new;
end;
$$;

-- Peristiwa keamanan. service_role (server aplikasi): semua peristiwa. Pengguna masuk: hanya peristiwa sandi miliknya sendiri;
-- Super Admin: pencabutan sesi akun lain. Pelaku selalu auth.uid(); tanpa pelaku = peristiwa sistem.
create function public.audit_security_event(p_event text, p_target uuid, p_outcome text default 'berhasil', p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor  uuid := (select auth.uid());
  v_role   text := coalesce(auth.jwt() ->> 'role', '');
  v_reason text;
  v_name   text;
begin
  if p_event is null or p_event not in ('Masuk gagal', 'Sandi diatur', 'Sandi direset', 'Sandi diubah', 'Sesi berakhir', 'Sesi dicabut') then
    raise exception 'Peristiwa keamanan tidak dikenal.' using errcode = '22023';
  end if;
  if p_outcome is null or p_outcome not in ('berhasil', 'gagal') then
    raise exception 'Hasil tidak dikenal.' using errcode = '22023';
  end if;

  if v_role <> 'service_role' then
    if v_actor is null or not public.is_session_valid() then
      raise exception 'Tidak berwenang.' using errcode = '42501';
    end if;
    -- Pengguna biasa: hanya peristiwa sandi miliknya sendiri. Super Admin: mencabut sesi akun lain.
    if not ((p_event in ('Sandi diatur', 'Sandi direset', 'Sandi diubah') and p_target = v_actor)
            or (p_event = 'Sesi dicabut' and public.is_super_admin())) then
      raise exception 'Tidak berwenang.' using errcode = '42501';
    end if;
  end if;

  select p.full_name into v_name from public.profiles p where p.id = p_target;

  if v_name is null then
    raise exception 'Akun tidak ditemukan.' using errcode = 'P0002';
  end if;

  -- Kategori alasan dari daftar putih; teks bebas tidak pernah disimpan.
  v_reason := case when p_reason in ('kata_sandi_salah', 'akun_nonaktif', 'akun_terkunci', 'sesi_dicabut', 'sesi_kedaluwarsa', 'perubahan_peran', 'penugasan_diubah', 'akun_dinonaktifkan', 'izin_diubah', 'keluar_perangkat_lain', 'tautan_pemulihan') then p_reason else null end;

  -- Kejadian kembar (beberapa tab, percobaan ulang) dalam 10 detik dicatat sekali.
  if exists (select 1 from public.audit_logs a
              where a.action = p_event and a.target_user_id = p_target and a.outcome = p_outcome
                and a.reason is not distinct from v_reason and a.at > now() - interval '10 seconds') then
    return;
  end if;

  perform set_config('yp.audit_entity', p_target::text, true);

  insert into public.audit_logs (actor_id, actor_name, action, object_type, object_label, summary, entity_id, target_user_id, outcome, reason)
  values (v_actor, coalesce((select p.full_name from public.profiles p where p.id = v_actor), 'Sistem'), p_event, 'Akun', v_name,
    case p_event
      when 'Masuk gagal' then 'Percobaan masuk gagal.'
      when 'Sandi diatur' then 'Kata sandi dibuat untuk akun baru.'
      when 'Sandi direset' then 'Kata sandi diatur ulang lewat tautan pemulihan.'
      when 'Sandi diubah' then 'Kata sandi diubah.'
      when 'Sesi berakhir' then 'Sesi berakhir.'
      else 'Sesi dicabut oleh administrator.'
    end,
    p_target::text, p_target, p_outcome, v_reason);
end;
$$;

revoke all on function public.audit_security_event(text, uuid, text, text) from public, anon;
grant execute on function public.audit_security_event(text, uuid, text, text) to authenticated, service_role;

-- Masuk gagal kini membawa kategori aman dan hasil. Fungsi lama (satu argumen) tetap ada untuk kompatibilitas.
create function public.audit_sign_in_failed(p_email text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  select p.id into v_id from auth.users u join public.profiles p on p.id = u.id where lower(u.email) = lower(btrim(coalesce(p_email, '')));

  -- Email yang tidak dikenal tidak dicatat (tidak membuka keberadaan akun dan tidak mengisi audit dengan tebakan).
  if v_id is null then
    return;
  end if;

  perform public.audit_security_event('Masuk gagal', v_id, 'gagal', p_reason);
end;
$$;

revoke all on function public.audit_sign_in_failed(text, text) from public, anon, authenticated;
grant execute on function public.audit_sign_in_failed(text, text) to service_role;

commit;

-- =====================================================================
-- ROLLBACK MANUAL: jalankan ulang audit_logs_enrich dari 20261211000000; drop function public.audit_security_event(text, uuid,
--   text, text), public.audit_sign_in_failed(text, text); drop index audit_logs_actor_idx, audit_logs_target_idx. Kolom
--   tambahan boleh dibiarkan.
-- =====================================================================
