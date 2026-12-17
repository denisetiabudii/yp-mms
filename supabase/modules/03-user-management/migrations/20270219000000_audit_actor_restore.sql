-- Memulihkan jejak pelaku pada Audit Log (2026-12-17). Migrasi 20270214000000 menulis ulang audit_logs_enrich dari definisi lama
-- (20261211000000), sehingga sejak diterapkan baris audit tidak lagi memuat email pelaku, pemrakarsa (pengguna/sistem), akun yang
-- dikenai tindakan, dan rujukan sesi. Akibatnya Super Admin unit juga tidak melihat peristiwa yang menyasar akun di unitnya.
-- Fungsi ini = definisi 20261212000000 ditambah keterangan persetujuan dari 20270214000000.
-- Baris yang sudah tercatat tidak diubah (Audit Log tidak boleh disunting).
--
-- Prasyarat: 20270214000000.

create or replace function public.audit_logs_enrich()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session text := (select public.session_claim_id());
  v_ctx     text := nullif(current_setting('yp.approval_ctx', true), '');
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

  if v_ctx is not null and position('Pengaju:' in coalesce(new.summary, '')) = 0 then
    new.summary := coalesce(new.summary, '') || ' [' || v_ctx || ']';
  end if;

  new.source := public.audit_request_context();

  return new;
end;
$$;

-- ROLLBACK (manual): jalankan ulang audit_logs_enrich dari 20270214000000.
