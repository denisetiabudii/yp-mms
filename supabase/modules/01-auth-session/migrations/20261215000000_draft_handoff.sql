-- =====================================================================
-- YP-MMS — penyerahan draf ke pengelola rapat (keputusan pemilik: "Manager hand-off")
-- Prasyarat: 20261214000000 (work_drafts, temp_access, yp_maintenance_sweep).
--
-- Pengguna yang kehilangan wewenang menulis (mis. perannya berubah) tidak diberi hak tulis baru. Ia MENYERAHKAN salinan drafnya
-- (dengan persetujuannya sendiri, satu tindakan eksplisit) kepada pengelola rapat itu. Pengelola meninjau, lalu menerimanya sebagai
-- DRAF MILIKNYA SENDIRI dan menyimpannya lewat formulir ubah rapat biasa, dengan wewenang, pemeriksaan, versi, dan audit miliknya.
-- Tidak ada isi yang diterapkan oleh basis data, tidak ada peningkatan hak, dan Super Admin tidak terlibat (tetap administratif murni).
--
--   * Penerima = orang yang can_manage_meeting(rapat) saat itu (bukan Super Admin). Isi hanya terlihat pengirim dan pengelola rapat itu.
--   * Satu penyerahan terbuka per (pengirim, rapat). Penerimaan serentak oleh dua pengelola: baris dikunci, yang kedua ditolak (YP001).
--   * Isi kedaluwarsa 30 hari dan dikosongkan saat diterima, ditolak, ditarik, atau kedaluwarsa.
--   * Audit: pelaku, target (pengirim), dan rapat (hanya awalan ID, tanpa judul).
-- =====================================================================

begin;

create table public.draft_handoffs (
  id          uuid primary key default gen_random_uuid(),
  sender_id   uuid not null references public.profiles (id) on delete cascade,
  meeting_id  uuid not null references public.meetings (id) on delete cascade,
  payload     jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 200000),
  note        text check (note is null or char_length(note) <= 300),
  status      text not null default 'submitted' check (status in ('submitted', 'accepted', 'rejected', 'withdrawn', 'expired')),
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '30 days',
  decided_by  uuid references public.profiles (id) on delete set null,
  decided_at  timestamptz,
  decision_note text check (decision_note is null or char_length(decision_note) <= 300)
);

create unique index draft_handoffs_one_open on public.draft_handoffs (sender_id, meeting_id) where status = 'submitted';
create index draft_handoffs_meeting_idx on public.draft_handoffs (meeting_id, status);

alter table public.draft_handoffs enable row level security;

-- Pengirim melihat miliknya; pengelola rapat itu melihat yang ditujukan kepadanya. Super Admin tidak.
create policy "draft_handoffs_select" on public.draft_handoffs
  for select to authenticated using (
    (select public.is_session_valid())
    and ((sender_id = (select auth.uid()) and (select public.is_workflow_user()))
         or (status = 'submitted' and (select public.can_manage_meeting(meeting_id)))));

revoke all on public.draft_handoffs from anon, authenticated;
grant select on public.draft_handoffs to authenticated;

create function public.handoff_audit(p_action text, p_target uuid, p_meeting uuid, p_summary text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
begin
  perform set_config('yp.audit_entity', p_target::text, true);

  insert into public.audit_logs (actor_id, actor_name, action, object_type, object_label, summary, entity_id, target_user_id, outcome)
  values (v_actor, coalesce((select p.full_name from public.profiles p where p.id = v_actor), 'Sistem'), p_action, 'Akun', 'Penyerahan draf',
          p_summary || ' (rapat #' || left(p_meeting::text, 8) || ').', p_target::text, p_target, 'berhasil');
end;
$$;

revoke all on function public.handoff_audit(text, uuid, uuid, text) from public, anon, authenticated;

-- Pengirim: menyerahkan salinan draf perubahan rapat miliknya. Drafnya sendiri tetap ada.
create function public.handoff_submit(p_draft uuid, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_d   public.work_drafts;
  v_id  uuid;
begin
  if v_uid is null or not public.is_session_valid() or not public.is_workflow_user() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if p_note is not null and char_length(p_note) > 300 then
    raise exception 'Catatan maksimal 300 karakter.' using errcode = '22023';
  end if;

  select * into v_d from public.work_drafts d where d.id = p_draft and d.owner_id = v_uid and d.status = 'active' and d.kind = 'meeting_edit';

  if not found then
    raise exception 'Draf tidak ditemukan.' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.meetings m where m.id = v_d.subject_id and m.deleted_at is null) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;

  begin
    insert into public.draft_handoffs (sender_id, meeting_id, payload, note)
    values (v_uid, v_d.subject_id, v_d.payload, nullif(btrim(coalesce(p_note, '')), ''))
    returning id into v_id;
  exception when unique_violation then
    raise exception 'Draf untuk rapat ini sudah diserahkan dan menunggu.' using errcode = 'YP001';
  end;

  perform public.handoff_audit('Draf diserahkan', v_uid, v_d.subject_id, 'Draf perubahan rapat diserahkan ke pengelola rapat');

  return v_id;
end;
$$;

revoke all on function public.handoff_submit(uuid, text) from public, anon;
grant execute on function public.handoff_submit(uuid, text) to authenticated;

-- Pengirim: menarik kembali. Isi dikosongkan.
create function public.handoff_withdraw(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.draft_handoffs;
begin
  if (select auth.uid()) is null or not public.is_session_valid() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select * into v_row from public.draft_handoffs h where h.id = p_id and h.sender_id = (select auth.uid()) for update;

  if not found or v_row.status <> 'submitted' then
    raise exception 'Tidak ada penyerahan aktif untuk ditarik.' using errcode = 'YP001';
  end if;

  update public.draft_handoffs set status = 'withdrawn', payload = '{}'::jsonb, decided_at = now() where id = p_id;
  perform public.handoff_audit('Penyerahan draf ditarik', v_row.sender_id, v_row.meeting_id, 'Penyerahan draf ditarik oleh pengirim');
end;
$$;

revoke all on function public.handoff_withdraw(uuid) from public, anon;
grant execute on function public.handoff_withdraw(uuid) to authenticated;

-- Kotak masuk pengelola: penyerahan yang menunggu untuk rapat yang dapat ia kelola. Tanpa isi draf (isi hanya dimuat saat menerima).
create function public.handoff_inbox()
returns table (id uuid, meeting_id uuid, meeting_title text, from_name text, note text, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select h.id, h.meeting_id, m.title, p.full_name, h.note, h.created_at
    from public.draft_handoffs h
    join public.meetings m on m.id = h.meeting_id and m.deleted_at is null
    join public.profiles p on p.id = h.sender_id
   where (select public.is_session_valid()) and (select public.is_workflow_user())
     and h.status = 'submitted' and h.expires_at > now() and h.sender_id <> (select auth.uid())
     and public.can_manage_meeting(h.meeting_id)
   order by h.created_at;
$$;

revoke all on function public.handoff_inbox() from public, anon;
grant execute on function public.handoff_inbox() to authenticated;

-- Pengelola: menerima = salinan menjadi DRAF MILIKNYA (ubah rapat). Ia lalu menyimpannya lewat formulir biasa dengan wewenangnya sendiri.
create function public.handoff_accept(p_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.draft_handoffs;
  v_new uuid;
begin
  if v_uid is null or not public.is_session_valid() or not public.is_workflow_user() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select * into v_row from public.draft_handoffs h where h.id = p_id for update;

  if not found or v_row.sender_id = v_uid or not public.can_manage_meeting(v_row.meeting_id) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if v_row.status <> 'submitted' or v_row.expires_at <= now() then
    raise exception 'Penyerahan ini sudah diputuskan atau kedaluwarsa.' using errcode = 'YP001';
  end if;

  begin
    insert into public.work_drafts (owner_id, kind, subject_id, label, payload)
    values (v_uid, 'meeting_edit', v_row.meeting_id, 'Perubahan rapat (draf)', v_row.payload)
    returning id into v_new;
  exception when unique_violation then
    raise exception 'Anda sudah memiliki draf perubahan untuk rapat ini. Selesaikan atau buang lebih dulu.' using errcode = 'YP001';
  end;

  update public.draft_handoffs set status = 'accepted', payload = '{}'::jsonb, decided_by = v_uid, decided_at = now() where id = p_id;
  perform public.handoff_audit('Draf diterima', v_row.sender_id, v_row.meeting_id, 'Draf penyerahan diterima pengelola rapat');

  return v_new;
end;
$$;

revoke all on function public.handoff_accept(uuid) from public, anon;
grant execute on function public.handoff_accept(uuid) to authenticated;

create function public.handoff_reject(p_id uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.draft_handoffs;
begin
  if v_uid is null or not public.is_session_valid() or not public.is_workflow_user() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if p_note is not null and char_length(p_note) > 300 then
    raise exception 'Catatan maksimal 300 karakter.' using errcode = '22023';
  end if;

  select * into v_row from public.draft_handoffs h where h.id = p_id for update;

  if not found or v_row.sender_id = v_uid or not public.can_manage_meeting(v_row.meeting_id) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if v_row.status <> 'submitted' then
    raise exception 'Penyerahan ini sudah diputuskan atau kedaluwarsa.' using errcode = 'YP001';
  end if;

  update public.draft_handoffs set status = 'rejected', payload = '{}'::jsonb, decided_by = v_uid, decided_at = now(), decision_note = nullif(btrim(coalesce(p_note, '')), '') where id = p_id;
  perform public.handoff_audit('Draf ditolak', v_row.sender_id, v_row.meeting_id, 'Draf penyerahan ditolak pengelola rapat');
end;
$$;

revoke all on function public.handoff_reject(uuid, text) from public, anon;
grant execute on function public.handoff_reject(uuid, text) to authenticated;

-- Status penyerahan milik pengirim (tanpa isi).
create function public.handoff_mine()
returns table (id uuid, meeting_id uuid, status text, created_at timestamptz, decided_at timestamptz, decision_note text)
language sql
stable
security definer
set search_path = ''
as $$
  select h.id, h.meeting_id, h.status, h.created_at, h.decided_at, h.decision_note
    from public.draft_handoffs h
   where h.sender_id = (select auth.uid()) and (select public.is_session_valid())
     and (h.status = 'submitted' or h.decided_at > now() - interval '14 days')
   order by h.created_at desc
   limit 20;
$$;

revoke all on function public.handoff_mine() from public, anon;
grant execute on function public.handoff_mine() to authenticated;

-- Penyapuan terpusat kini juga mengedarkan penyerahan yang kedaluwarsa (isi dikosongkan, diaudit oleh Sistem).
create or replace function public.yp_maintenance_sweep()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_access integer := public.temp_access_sweep();
  v_drafts integer := public.work_drafts_sweep();
  v_handoffs integer := 0;
  r record;
begin
  for r in select h.id, h.sender_id, h.meeting_id from public.draft_handoffs h where h.status = 'submitted' and h.expires_at <= now() for update skip locked loop
    update public.draft_handoffs set status = 'expired', payload = '{}'::jsonb, decided_at = now() where id = r.id;
    perform public.handoff_audit('Penyerahan draf berakhir', r.sender_id, r.meeting_id, 'Penyerahan draf kedaluwarsa tanpa keputusan');
    v_handoffs := v_handoffs + 1;
  end loop;

  return jsonb_build_object('temp_access_expired', v_access, 'drafts_expired', v_drafts, 'handoffs_expired', v_handoffs);
end;
$$;

commit;

-- =====================================================================
-- ROLLBACK MANUAL: jalankan ulang yp_maintenance_sweep dari 20261214000000; drop function public.handoff_submit(uuid, text),
--   handoff_withdraw(uuid), handoff_inbox(), handoff_accept(uuid), handoff_reject(uuid, text), handoff_mine(),
--   handoff_audit(text, uuid, uuid, text); drop table public.draft_handoffs.
-- =====================================================================
