-- =====================================================================
-- YP-MMS — konteks perangkat dan lokasi perkiraan pada audit log (PRD 15.3), dipercaya hanya bila ditandatangani server
-- Prasyarat: metadata audit (20261208000000).
--
-- Masalah yang diperbaiki: kolom `source` selama ini diisi dari header `user-agent` yang DILIHAT BASIS DATA, yaitu milik server
-- aplikasi ("node"), bukan peramban pengguna. Semua baris yang ada bernilai {"agent":"node"}.
--
-- Rancangan:
--   * Server aplikasi membaca permintaan peramban, mengurai perangkat, sistem operasi, peramban, dan lokasi perkiraan
--     (negara/wilayah/kota dari header geolokasi platform hosting), lalu mengirimkannya ke basis data pada header
--     `x-yp-context` = <payload base64url>.<HMAC-SHA256>. Kunci HMAC dibuat di basis data, tidak pernah ada di berkas,
--     dan hanya dapat dibaca role service_role (server aplikasi).
--   * Pemicu audit hanya menerima konteks yang tanda tangannya sah dan belum lewat 10 menit. Header tanpa tanda tangan,
--     tanda tangan salah, atau kedaluwarsa DIABAIKAN (source = null): pengguna tidak dapat memalsukan lokasi atau perangkat
--     dengan memanggil API langsung.
--   * Tidak ada alamat IP, koordinat, atau isi header lain yang disimpan. Lokasi yang tidak diketahui disimpan eksplisit
--     sebagai "unknown", tidak ditebak. Baris lama tidak diubah (audit hanya-tambah).
-- =====================================================================

begin;

create table public.audit_context_key (
  id     boolean primary key default true check (id),
  secret text not null
);

alter table public.audit_context_key enable row level security;
revoke all on public.audit_context_key from public, anon, authenticated, service_role;

-- Dua UUID acak berkualitas kriptografis (gen_random_uuid memakai sumber acak kuat) = 244 bit.
insert into public.audit_context_key (secret) values (replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''));

-- Hanya server aplikasi (service_role) yang membaca kunci, untuk menandatangani konteks.
create function public.audit_context_secret()
returns text
language sql
stable
security definer
set search_path = ''
as $$ select k.secret from public.audit_context_key k; $$;

revoke all on function public.audit_context_secret() from public, anon, authenticated;
grant execute on function public.audit_context_secret() to service_role;

-- HMAC-SHA256 (RFC 2104) tanpa ekstensi: sha256() bawaan dan XOR per byte. Hasil heksadesimal huruf kecil.
create function public.audit_hmac_sha256(p_key text, p_message text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  k    bytea := convert_to(p_key, 'UTF8');
  ipad bytea;
  opad bytea;
  i    integer;
begin
  if length(k) > 64 then
    k := sha256(k);
  end if;

  k := k || decode(repeat('00', 64 - length(k)), 'hex');
  ipad := k;
  opad := k;

  for i in 0..63 loop
    ipad := set_byte(ipad, i, get_byte(k, i) # 54);
    opad := set_byte(opad, i, get_byte(k, i) # 92);
  end loop;

  return encode(sha256(opad || sha256(ipad || convert_to(p_message, 'UTF8'))), 'hex');
end;
$$;

revoke all on function public.audit_hmac_sha256(text, text) from public, anon, authenticated;

-- Konteks permintaan yang sah, atau null. Hanya nilai dari daftar putih yang diteruskan, dengan panjang dibatasi.
create function public.audit_request_context()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_headers text := nullif(current_setting('request.headers', true), '');
  v_value   text;
  v_payload text;
  v_mac     text;
  v_secret  text;
  v_json    jsonb;
  v_device  text;
  v_country text;
begin
  if v_headers is null then
    return null;
  end if;

  v_value := v_headers::jsonb ->> 'x-yp-context';

  if v_value is null or position('.' in v_value) = 0 then
    return null;
  end if;

  v_payload := split_part(v_value, '.', 1);
  v_mac := lower(split_part(v_value, '.', 2));

  select k.secret into v_secret from public.audit_context_key k;

  if v_secret is null or v_mac <> public.audit_hmac_sha256(v_secret, v_payload) then
    return null;
  end if;

  v_json := convert_from(decode(translate(v_payload, '-_', '+/') || repeat('=', (4 - length(v_payload) % 4) % 4), 'base64'), 'UTF8')::jsonb;

  -- Konteks hanya berlaku sebentar: mengurangi manfaat salinan yang bocor.
  if abs(extract(epoch from now()) - (v_json ->> 'iat')::numeric) > 600 then
    return null;
  end if;

  v_device := case when v_json ->> 'device' in ('desktop', 'tablet', 'mobile') then v_json ->> 'device' else 'unknown' end;
  v_country := case when (v_json ->> 'country') ~ '^[A-Z]{2}$' then v_json ->> 'country' end;

  return jsonb_build_object(
    'v', 2,
    'device', v_device,
    'os', coalesce(nullif(left(v_json ->> 'os', 40), ''), 'unknown'),
    'browser', coalesce(nullif(left(v_json ->> 'browser', 40), ''), 'unknown'),
    'location', case
      when v_country is null then to_jsonb('unknown'::text)
      else jsonb_strip_nulls(jsonb_build_object(
        'country', v_country,
        'region', nullif(left(v_json ->> 'region', 60), ''),
        'city', nullif(left(v_json ->> 'city', 80), '')))
    end);
exception when others then
  return null;
end;
$$;

revoke all on function public.audit_request_context() from public, anon, authenticated;

-- Pemicu audit yang sama seperti 20261208000000, tetapi `source` kini berasal dari konteks bertanda tangan.
create or replace function public.audit_logs_enrich()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.actor_role := (select p.role from public.profiles p where p.id = new.actor_id);

  new.entity_id := coalesce(
    new.entity_id,
    (select c ->> 'after' from jsonb_array_elements(case when jsonb_typeof(new.changes) = 'array' then new.changes else '[]'::jsonb end) c
      where c ->> 'field' like 'ID %' limit 1),
    nullif(current_setting('yp.audit_entity', true), ''));
  new.reason := coalesce(new.reason, nullif(current_setting('yp.audit_reason', true), ''));
  perform set_config('yp.audit_reason', '', true);

  new.source := public.audit_request_context();

  return new;
end;
$$;

commit;

-- =====================================================================
-- ROLLBACK MANUAL: jalankan ulang audit_logs_enrich dari 20261208000000; drop function public.audit_request_context(),
--   public.audit_hmac_sha256(text, text), public.audit_context_secret(); drop table public.audit_context_key.
-- =====================================================================
