-- =====================================================================
-- YP-MMS — metadata audit (PRD 15.3) dan peristiwa masuk/keluar (FR-016)
-- Prasyarat: audit log (20261114000000), pencabutan sesi (20261128000000).
--
--   * Kolom baru: role pelaku (snapshot), ID objek, sumber permintaan yang aman (peramban saja, tanpa IP, token, atau
--     sandi), dan alasan perubahan bila tersedia. Baris lama tidak diubah (audit hanya-tambah).
--   * Alasan rapat Rahasia tidak dicatat.
--   * "Masuk" dan "Keluar" dicatat oleh pengguna yang bersangkutan; "Masuk gagal" hanya oleh server (service_role),
--     hanya untuk email yang dikenal, tanpa menyimpan isian apa pun.
-- =====================================================================

begin;

alter table public.audit_logs
  add column actor_role public.app_role,
  add column entity_id  text,
  add column source     jsonb,
  add column reason     text;

create function public.audit_logs_enrich()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_headers text := current_setting('request.headers', true);
  v_agent   text;
begin
  new.actor_role := (select p.role from public.profiles p where p.id = new.actor_id);

  new.entity_id := coalesce(
    new.entity_id,
    (select c ->> 'after' from jsonb_array_elements(case when jsonb_typeof(new.changes) = 'array' then new.changes else '[]'::jsonb end) c
      where c ->> 'field' like 'ID %' limit 1),
    nullif(current_setting('yp.audit_entity', true), ''));
  new.reason := coalesce(new.reason, nullif(current_setting('yp.audit_reason', true), ''));
  perform set_config('yp.audit_reason', '', true);

  begin
    v_agent := nullif(v_headers, '')::jsonb ->> 'user-agent';
  exception when others then
    v_agent := null;
  end;
  new.source := case when v_agent is null then null else jsonb_build_object('agent', left(v_agent, 200)) end;

  return new;
end;
$$;

create trigger audit_logs_enrich_insert
  before insert on public.audit_logs
  for each row execute function public.audit_logs_enrich();

-- Mencatat objek yang sedang diubah dalam transaksi ini, untuk entri audit yang menyusul.
create function public.audit_remember_entity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('yp.audit_entity', coalesce(to_jsonb(new) ->> 'id', ''), true);
  return new;
end;
$$;

create trigger profiles_audit_entity after insert or update on public.profiles
  for each row execute function public.audit_remember_entity();
create trigger org_nodes_audit_entity after insert or update on public.org_nodes
  for each row execute function public.audit_remember_entity();
create trigger meetings_audit_entity after insert or update on public.meetings
  for each row execute function public.audit_remember_entity();

create function public.audit_remember_cancel_reason()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'dibatalkan' and old.status <> 'dibatalkan' and new.classification <> 'rahasia' then
    perform set_config('yp.audit_reason', left(coalesce(new.cancel_reason, ''), 500), true);
  end if;
  return new;
end;
$$;

create trigger meetings_audit_cancel_reason after update on public.meetings
  for each row execute function public.audit_remember_cancel_reason();

-- p_event: 'masuk' atau 'keluar', untuk akun pemanggil sendiri.
create function public.audit_session(p_event text)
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
  if p_event is null or p_event not in ('masuk', 'keluar') then
    raise exception 'Peristiwa tidak dikenal.' using errcode = '22023';
  end if;

  select p.full_name into v_name from public.profiles p where p.id = (select auth.uid());
  perform set_config('yp.audit_entity', (select auth.uid())::text, true);
  perform public.write_audit(case when p_event = 'masuk' then 'Masuk' else 'Keluar' end, 'Akun', v_name,
    case when p_event = 'masuk' then 'Masuk ke aplikasi.' else 'Keluar dari aplikasi.' end);
end;
$$;

create function public.audit_sign_in_failed(p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id   uuid;
  v_name text;
begin
  select p.id, p.full_name into v_id, v_name
    from auth.users u join public.profiles p on p.id = u.id
   where lower(u.email) = lower(btrim(coalesce(p_email, '')));

  if v_id is null then
    return;
  end if;

  -- Paling banyak satu entri per akun per menit agar percobaan beruntun tidak membanjiri audit.
  if exists (select 1 from public.audit_logs a where a.action = 'Masuk gagal' and a.entity_id = v_id::text and a.at > now() - interval '1 minute') then
    return;
  end if;

  insert into public.audit_logs (actor_id, actor_name, action, object_type, object_label, summary, entity_id)
  values (null, 'Sistem', 'Masuk gagal', 'Akun', v_name, 'Percobaan masuk gagal.', v_id::text);
end;
$$;

revoke all on function public.audit_logs_enrich(), public.audit_remember_entity(), public.audit_remember_cancel_reason() from public, anon, authenticated;
revoke all on function public.audit_session(text) from public, anon;
grant execute on function public.audit_session(text) to authenticated;
revoke all on function public.audit_sign_in_failed(text) from public, anon, authenticated;
grant execute on function public.audit_sign_in_failed(text) to service_role;

commit;

-- =====================================================================
-- ROLLBACK MANUAL: drop trigger audit_logs_enrich_insert, profiles_audit_entity, org_nodes_audit_entity,
--   meetings_audit_entity, meetings_audit_cancel_reason beserta fungsinya; drop function public.audit_session(text),
--   public.audit_sign_in_failed(text). Kolom tambahan boleh dibiarkan.
-- =====================================================================
