-- =====================================================================
-- YP-MMS — pelengkap kebutuhan PRD yang sudah terdefinisi
-- Prasyarat: alur notulen (20261201000000), tindak lanjut (20261202000000), batas wewenang (20261206000000).
--
--   * Pembahasan per agenda: ringkasan, poin penting, fakta/data, masukan, isu (PRD FR-007, 8.1). Semua opsional
--     kecuali ringkasan saat diajukan.
--   * Administrasi jenis rapat dan batas hari tinjauan notulen oleh Super Admin (PRD 13).
--   * Aturan selesai per unit (PRD 10 r9): "catatan atau bukti" (bawaan, perilaku sekarang) atau "wajib bukti".
-- =====================================================================

begin;

create or replace function public.minute_clean_content(p_meeting uuid, p_content jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_item      jsonb;
  v_order     integer;
  v_id        text;
  v_owner     text;
  v_orders    integer[] := '{}';
  v_ids       text[] := '{}';
  v_notes     jsonb := '[]'::jsonb;
  v_decisions jsonb := '[]'::jsonb;
begin
  if p_content is null or jsonb_typeof(p_content) <> 'object' or pg_column_size(p_content) > 1000000
     or jsonb_typeof(coalesce(p_content -> 'agendaNotes', '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p_content -> 'decisions', '[]'::jsonb)) <> 'array' then
    raise exception 'Isi notulen tidak valid.' using errcode = '22023';
  end if;

  for v_item in select * from jsonb_array_elements(coalesce(p_content -> 'agendaNotes', '[]'::jsonb)) loop
    if jsonb_typeof(v_item) <> 'object' or coalesce(v_item ->> 'agendaOrder', '') !~ '^[0-9]{1,4}$' then
      raise exception 'Catatan agenda tidak valid.' using errcode = '22023';
    end if;

    v_order := (v_item ->> 'agendaOrder')::integer;

    if v_order = any (v_orders)
       or not exists (select 1 from public.meeting_agendas a where a.meeting_id = p_meeting and a.position = v_order) then
      raise exception 'Catatan agenda tidak sesuai dengan agenda rapat. Muat ulang lalu coba lagi.' using errcode = '22023';
    end if;

    v_orders := v_orders || v_order;
    v_notes := v_notes || jsonb_build_array(jsonb_build_object('agendaOrder', v_order,
      'discussion', public.minute_text(v_item, 'discussion', 5000, 'Pembahasan agenda'),
      'keyPoints', public.minute_text(v_item, 'keyPoints', 5000, 'Poin penting'),
      'facts', public.minute_text(v_item, 'facts', 5000, 'Fakta dan data'),
      'inputs', public.minute_text(v_item, 'inputs', 5000, 'Masukan'),
      'issues', public.minute_text(v_item, 'issues', 5000, 'Isu')));
  end loop;

  if jsonb_array_length(coalesce(p_content -> 'decisions', '[]'::jsonb)) > 100 then
    raise exception 'Keputusan terlalu banyak.' using errcode = '22023';
  end if;

  for v_item in select * from jsonb_array_elements(coalesce(p_content -> 'decisions', '[]'::jsonb)) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Keputusan tidak valid.' using errcode = '22023';
    end if;

    v_id := coalesce(nullif(v_item ->> 'id', ''), gen_random_uuid()::text);
    v_owner := coalesce(v_item ->> 'ownerId', '');

    if v_id !~ '^[A-Za-z0-9_-]{1,64}$' or v_id = any (v_ids) then
      raise exception 'ID keputusan harus unik di dalam notulen.' using errcode = '22023';
    end if;
    if v_owner <> '' and not (v_owner ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        and exists (select 1 from public.profiles p where p.id = v_owner::uuid and p.is_active and p.role <> 'super_admin')) then
      raise exception 'Penanggung jawab keputusan harus pengguna aktif.' using errcode = '22023';
    end if;
    if v_item -> 'needsAction' is not null and jsonb_typeof(v_item -> 'needsAction') <> 'boolean' then
      raise exception 'Keputusan tidak valid.' using errcode = '22023';
    end if;

    v_ids := v_ids || v_id;
    v_decisions := v_decisions || jsonb_build_array(jsonb_build_object(
      'id', v_id,
      'text', public.minute_text(v_item, 'text', 1000, 'Rumusan keputusan'),
      'basis', public.minute_text(v_item, 'basis', 1000, 'Dasar keputusan'),
      'needsAction', coalesce((v_item ->> 'needsAction')::boolean, true),
      'category', public.minute_text(v_item, 'category', 60, 'Kategori keputusan'),
      'ownerId', v_owner));
  end loop;

  return jsonb_build_object(
    'agendaNotes', v_notes,
    'conclusion', public.minute_text(p_content, 'conclusion', 5000, 'Kesimpulan'),
    'obstacles', public.minute_text(p_content, 'obstacles', 5000, 'Kendala'),
    'recommendations', public.minute_text(p_content, 'recommendations', 5000, 'Rekomendasi'),
    'decisions', v_decisions);
end;
$$;

create function public.admin_save_meeting_type(p_id uuid, p_code text, p_name text, p_active boolean, p_sort integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id   uuid := p_id;
  v_name text := btrim(coalesce(p_name, ''));
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if char_length(v_name) not between 2 and 60 then
    raise exception 'Nama jenis rapat harus 2-60 karakter.' using errcode = '22023';
  end if;

  if v_id is null then
    if coalesce(p_code, '') !~ '^[a-z0-9_]{2,30}$' then
      raise exception 'Kode harus 2-30 huruf kecil, angka, atau garis bawah.' using errcode = '22023';
    end if;
    insert into public.meeting_types (code, name, is_active, sort_order)
    values (p_code, v_name, coalesce(p_active, true), coalesce(p_sort, 0)) returning id into v_id;
  else
    update public.meeting_types set name = v_name, is_active = coalesce(p_active, is_active), sort_order = coalesce(p_sort, sort_order) where id = v_id;
    if not found then
      raise exception 'Jenis rapat tidak ditemukan.' using errcode = 'P0002';
    end if;
    if not exists (select 1 from public.meeting_types t where t.is_active) then
      raise exception 'Minimal satu jenis rapat harus aktif.' using errcode = '22023';
    end if;
  end if;

  perform set_config('yp.audit_entity', v_id::text, true);
  perform public.write_audit(case when p_id is null then 'Buat' else 'Ubah' end, 'Jenis Rapat', v_name,
    case when p_id is null then 'Jenis rapat ditambahkan.' else 'Jenis rapat diubah.' end,
    jsonb_build_array(jsonb_build_object('field', 'Aktif', 'before', null, 'after', coalesce(p_active, true)::text)));

  return v_id;
end;
$$;

create function public.admin_set_review_sla(p_days integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old text;
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if p_days is null or p_days not between 1 and 30 then
    raise exception 'Batas tinjauan harus 1-30 hari.' using errcode = '22023';
  end if;

  select value::text into v_old from public.app_settings where key = 'minute_review_sla_days';
  update public.app_settings set value = to_jsonb(p_days) where key = 'minute_review_sla_days';
  perform public.write_audit('Ubah', 'Pengaturan', 'Batas tinjauan notulen', 'Batas hari tinjauan notulen diubah.',
    jsonb_build_array(jsonb_build_object('field', 'Hari', 'before', v_old, 'after', p_days::text)));
end;
$$;

create table public.unit_completion_rules (
  org_node_id uuid primary key references public.org_nodes (id) on delete cascade,
  rule        text not null check (rule in ('note_or_evidence', 'evidence_required'))
);

alter table public.unit_completion_rules enable row level security;
create policy "unit_completion_rules_select" on public.unit_completion_rules
  for select to authenticated using ((select public.is_session_valid()));
revoke all on public.unit_completion_rules from anon, authenticated;
grant select on public.unit_completion_rules to authenticated;
revoke insert, update, delete, truncate on public.unit_completion_rules from service_role;

create function public.admin_set_completion_rule(p_unit uuid, p_rule text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  select n.name into v_name from public.org_nodes n where n.id = p_unit and n.kind = 'unit';
  if v_name is null then
    raise exception 'Unit tidak ditemukan.' using errcode = 'P0002';
  end if;
  if p_rule is null or p_rule not in ('note_or_evidence', 'evidence_required') then
    raise exception 'Aturan tidak dikenal.' using errcode = '22023';
  end if;

  insert into public.unit_completion_rules (org_node_id, rule) values (p_unit, p_rule)
  on conflict (org_node_id) do update set rule = excluded.rule;
  perform set_config('yp.audit_entity', p_unit::text, true);
  perform public.write_audit('Ubah', 'Pengaturan', 'Aturan selesai ' || v_name, 'Aturan penyelesaian tindak lanjut unit diubah.',
    jsonb_build_array(jsonb_build_object('field', 'Aturan', 'before', null, 'after', p_rule)));
end;
$$;

-- Unit tugas: unit rapat asal; untuk instruksi langsung, unit penugasan pertama PIC.
create function public.action_unit(p_action uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select public.org_node_unit(coalesce(
    (select m.org_node_id from public.action_items a join public.meetings m on m.id = a.meeting_id where a.id = p_action),
    (select ua.org_node_id from public.action_items a join public.user_assignments ua on ua.user_id = a.pic_id
      where a.id = p_action order by ua.created_at, ua.id limit 1)));
$$;

create function public.action_completion_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.action = 'Diajukan untuk verifikasi' and coalesce(btrim(new.evidence), '') = ''
     and exists (select 1 from public.unit_completion_rules r where r.org_node_id = public.action_unit(new.action_id) and r.rule = 'evidence_required') then
    raise exception 'Unit ini mewajibkan bukti penyelesaian.' using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger action_updates_completion_rule before insert on public.action_updates
  for each row execute function public.action_completion_guard();

revoke all on function public.action_unit(uuid), public.action_completion_guard() from public, anon, authenticated;
revoke all on function public.admin_save_meeting_type(uuid, text, text, boolean, integer), public.admin_set_review_sla(integer), public.admin_set_completion_rule(uuid, text) from public, anon;
grant execute on function public.admin_save_meeting_type(uuid, text, text, boolean, integer), public.admin_set_review_sla(integer), public.admin_set_completion_rule(uuid, text) to authenticated;

commit;

-- =====================================================================
-- ROLLBACK MANUAL: jalankan ulang minute_clean_content dari 20261201000000; drop trigger action_updates_completion_rule
--   on public.action_updates; drop function public.action_completion_guard(), public.action_unit(uuid),
--   public.admin_save_meeting_type(uuid, text, text, boolean, integer), public.admin_set_review_sla(integer),
--   public.admin_set_completion_rule(uuid, text); drop table public.unit_completion_rules.
-- =====================================================================
