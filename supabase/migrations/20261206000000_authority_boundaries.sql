-- =====================================================================
-- YP-MMS — batas wewenang (keputusan pemilik proyek, PRD 5 dan 5.1)
-- Prasyarat: tindak lanjut (20261202000000) dan penanggung jawab rapat (20261129000000).
--
--   * Super Admin murni peran administrasi dan keamanan: tidak pernah melihat atau mengelola rapat, notulen, atau
--     tugas, walau terlibat, ditugaskan, atau diberi izin. Pemulihan akun (20261130000000) tetap administratif.
--   * Super Admin tidak dapat ditambahkan sebagai pimpinan, notulis, moderator, peserta, pemilik agenda, penerima izin,
--     PIC, pendukung, atau verifikator. Baris lama tidak dihapus; aksesnya hilang.
--   * Instruksi langsung (tanpa rapat) mengikuti cakupan organisasi PIC: CEO dan Direktur Unit hanya melihat dan
--     mengelola bila PIC bertugas dalam cakupannya. PIC baru harus berada dalam cakupan pemberi atau pengubah.
--   * Pembaruan progres memberi tahu verifikator (PRD 16.1).
-- =====================================================================

begin;

do $guard$
begin
  if to_regprocedure('public.action_create(uuid, text, uuid, text, uuid, uuid[], timestamptz, public.action_priority, text, uuid)') is null then
    raise exception 'Modul tindak lanjut belum ada; terapkan migrasi sebelumnya lebih dahulu.';
  end if;
end
$guard$;

-- Sesi sah DAN bukan Super Admin.
create function public.is_workflow_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select coalesce(public.is_session_valid() and public.my_role() <> 'super_admin', false); $$;

create or replace function public.can_view_meeting(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select
      m.deleted_at is null
      and public.is_workflow_user()
      and (
        m.leader_id = (select auth.uid())
        or m.notetaker_id = (select auth.uid())
        or exists (select 1 from public.meeting_participants mp
                    where mp.meeting_id = m.id and mp.user_id = (select auth.uid()))
        or exists (select 1 from public.meeting_access ma
                    where ma.meeting_id = m.id and ma.user_id = (select auth.uid()))
        or public.can_manage_access(m.id)
        or (m.classification = 'umum'
            and public.org_node_unit(m.org_node_id) in (select public.my_unit_ids()))
        or (m.classification = 'internal'
            and public.my_role() in ('ceo', 'direktur_unit', 'manager', 'kepala_divisi')
            and m.org_node_id in (select public.my_org_scope()))
      )
    from public.meetings m
    where m.id = p_meeting
  ), false);
$$;

-- Penugasan orang tersebut menyentuh cakupan organisasi pemanggil.
create function public.in_my_scope(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.user_assignments ua
                  where ua.user_id = p_user and ua.org_node_id in (select public.my_org_scope()));
$$;

create or replace function public.can_view_action(p_action uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_workflow_user() and exists (
    select 1 from public.action_items a
     where a.id = p_action
       and (a.pic_id = (select auth.uid()) or a.verifier_id = (select auth.uid()) or a.created_by = (select auth.uid())
            or exists (select 1 from public.action_supporters s where s.action_id = a.id and s.user_id = (select auth.uid()))
            or (a.meeting_id is not null and public.can_view_meeting(a.meeting_id))
            or (a.meeting_id is null and public.my_role() in ('ceo', 'direktur_unit') and public.in_my_scope(a.pic_id)))
  );
$$;

create or replace function public.can_create_action(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    public.is_workflow_user() and case
      when p_meeting is null then public.my_role() in ('ceo', 'direktur_unit')
      else public.can_view_meeting(p_meeting) and exists (
        select 1 from public.meetings m
         where m.id = p_meeting
           and (m.leader_id = (select auth.uid()) or m.notetaker_id = (select auth.uid()) or public.can_manage_meeting(m.id)))
    end, false);
$$;

create or replace function public.can_manage_action(p_action uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.is_workflow_user() and exists (
    select 1 from public.action_items a
     where a.id = p_action
       and (a.verifier_id = (select auth.uid())
            or case when a.meeting_id is not null then public.can_manage_meeting(a.meeting_id)
                    else public.my_role() in ('ceo', 'direktur_unit') and public.in_my_scope(a.pic_id) end)
  ), false);
$$;

/* ------------------------------------------- Super Admin tidak dapat dilibatkan ------------------------------------------- */

create function public.assert_not_super_admin(p_user uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_user is not null and exists (select 1 from public.profiles p where p.id = p_user and p.role = 'super_admin') then
    raise exception 'Super Admin tidak dapat dilibatkan dalam rapat atau tindak lanjut.' using errcode = '22023';
  end if;
end;
$$;

-- Satu pemicu untuk semua tabel: argumen = nama kolom yang berisi ID pengguna. Hanya nilai baru yang diperiksa.
create function public.workflow_people_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_column text;
  v_new    text;
begin
  foreach v_column in array tg_argv loop
    v_new := to_jsonb(new) ->> v_column;

    if v_new is not null and (tg_op = 'INSERT' or v_new is distinct from (to_jsonb(old) ->> v_column)) then
      perform public.assert_not_super_admin(v_new::uuid);
    end if;
  end loop;

  return new;
end;
$$;

create trigger meetings_people_guard before insert or update on public.meetings
  for each row execute function public.workflow_people_guard('leader_id', 'notetaker_id', 'moderator_id');
create trigger meeting_participants_people_guard before insert or update on public.meeting_participants
  for each row execute function public.workflow_people_guard('user_id');
create trigger meeting_access_people_guard before insert or update on public.meeting_access
  for each row execute function public.workflow_people_guard('user_id');
create trigger meeting_agendas_people_guard before insert or update on public.meeting_agendas
  for each row execute function public.workflow_people_guard('owner_id');
create trigger action_items_people_guard before insert or update on public.action_items
  for each row execute function public.workflow_people_guard('pic_id', 'verifier_id');
create trigger action_supporters_people_guard before insert or update on public.action_supporters
  for each row execute function public.workflow_people_guard('user_id');

-- Instruksi langsung: PIC harus dalam cakupan pemberi atau pengubah.
create function public.direct_action_scope_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.meeting_id is null and (select auth.uid()) is not null
     and (tg_op = 'INSERT' or new.pic_id is distinct from old.pic_id)
     and not public.in_my_scope(new.pic_id) then
    raise exception 'PIC instruksi langsung harus berada dalam cakupan organisasi Anda.' using errcode = '22023';
  end if;

  return new;
end;
$$;

create trigger action_items_direct_scope before insert or update on public.action_items
  for each row execute function public.direct_action_scope_guard();

/* ------------------------------------------- Daftar orang tanpa Super Admin ------------------------------------------- */

create or replace function public.assignable_people()
returns table (id uuid, full_name text, position_label text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (public.is_session_valid() and public.my_role() in ('direktur_unit', 'manager', 'kepala_divisi')) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  return query
    select p.id, p.full_name, public.person_position_label(p.id)
      from public.profiles p
     where p.is_active and p.role <> 'super_admin'
     order by p.full_name, p.id;
end;
$$;

create or replace function public.action_people()
returns table (id uuid, full_name text, position_label text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (public.is_workflow_user() and (
       public.can_create_action(null)
       or exists (select 1 from public.meetings m where m.deleted_at is null and public.can_create_action(m.id))
       or exists (select 1 from public.action_items a where public.can_manage_action(a.id)))) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  return query
    select p.id, p.full_name, public.person_position_label(p.id)
      from public.profiles p
     where p.is_active and p.role <> 'super_admin'
     order by p.full_name, p.id;
end;
$$;

/* ------------------------------------------------- Notifikasi progres ------------------------------------------------- */

create function public.action_progress_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.action_items;
begin
  if new.action = 'Progres diperbarui' then
    select * into v_row from public.action_items where id = new.action_id;
    perform public.notify_action(new.action_id, array[v_row.verifier_id], 'tugas-baru',
      'Progres ' || public.action_number(v_row.seq) || ' menjadi ' || new.progress || '%: ' || v_row.title);
  end if;

  return new;
end;
$$;

create trigger action_updates_notify after insert on public.action_updates
  for each row execute function public.action_progress_notify();

revoke all on function public.assert_not_super_admin(uuid), public.workflow_people_guard(), public.direct_action_scope_guard(),
  public.action_progress_notify(), public.in_my_scope(uuid) from public, anon, authenticated;
revoke all on function public.is_workflow_user() from public, anon;
grant execute on function public.is_workflow_user() to authenticated;

commit;

-- =====================================================================
-- ROLLBACK MANUAL: jalankan ulang definisi can_view_meeting (20261129000000), can_view_action/can_create_action/
--   can_manage_action/action_people (20261202000000), assignable_people (20261118000000); lalu drop pemicu dan fungsi
--   *_people_guard, action_items_direct_scope, action_updates_notify, is_workflow_user, in_my_scope,
--   assert_not_super_admin, direct_action_scope_guard, action_progress_notify.
-- =====================================================================
