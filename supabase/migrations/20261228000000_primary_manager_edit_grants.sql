-- =====================================================================
-- Keputusan pemilik 2026-12-10: penanggung jawab utama, izin edit terpisah, dan notifikasi pengajuan/penyerahan.
--
--   * Penanggung jawab UTAMA (awalnya pembuat rapat): satu-satunya yang menambah/mencabut penanggung jawab lain dan
--     mengalihkan peran utama. Ia tidak dapat dicabut; tidak ada yang dapat mencabut dirinya sendiri.
--   * Penanggung jawab lain: tetap boleh mengubah rapat serta memberi/mencabut izin akses, tidak boleh mencabut sesama
--     maupun yang utama.
--   * Izin akses: "lihat saja" atau "boleh edit". Editor tidak dapat mengatur akses maupun penanggung jawab.
--   * Rapat non-Rahasia: hanya penanggung jawab dan editor yang mengubahnya. Pengelola unit hanya mengambil alih bila rapat
--     TIDAK punya penanggung jawab utama yang layak (nonaktif/pindah), agar rapat tidak terkunci.
--   * Pengajuan akses sementara dan penyerahan draf masuk ke notifikasi pihak terkait (tanpa judul untuk pihak yang tidak
--     berhak melihat rapatnya).
-- =====================================================================

begin;

alter table public.meeting_managers add column is_primary boolean not null default false;
alter table public.meeting_access add column can_edit boolean not null default false;

create unique index meeting_managers_one_primary on public.meeting_managers (meeting_id) where is_primary;

-- Penanggung jawab pertama sebuah rapat menjadi utama; berikutnya tidak.
create function public.meeting_managers_primary_default()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.is_primary := not exists (select 1 from public.meeting_managers mm where mm.meeting_id = new.meeting_id and mm.is_primary);

  return new;
end;
$$;
create trigger meeting_managers_primary_default before insert on public.meeting_managers
  for each row execute function public.meeting_managers_primary_default();

-- Utama hilang (mis. akun dihapus atau diganti Super Admin): yang layak dan paling lama menggantikan.
create function public.meeting_managers_primary_succeed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_node uuid;
begin
  if not old.is_primary then
    return null;
  end if;

  select m.org_node_id into v_node from public.meetings m where m.id = old.meeting_id;

  if v_node is null or exists (select 1 from public.meeting_managers mm where mm.meeting_id = old.meeting_id and mm.is_primary) then
    return null;
  end if;

  update public.meeting_managers mm set is_primary = true
   where mm.meeting_id = old.meeting_id
     and mm.user_id = (select x.user_id from public.meeting_managers x where x.meeting_id = old.meeting_id
                        order by public.is_eligible_manager(x.user_id, v_node) desc, x.created_at, x.user_id limit 1);

  return null;
end;
$$;
create trigger meeting_managers_primary_succeed after delete on public.meeting_managers
  for each row execute function public.meeting_managers_primary_succeed();

create function public.has_primary_manager(p_meeting uuid, p_node uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.meeting_managers mm
                  where mm.meeting_id = p_meeting and mm.is_primary and public.is_eligible_manager(mm.user_id, p_node));
$$;

-- Penanggung jawab utama; bila yang utama tidak lagi layak, penanggung jawab lain boleh bertindak sebagai utama.
create function public.is_primary_manager(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.can_manage_access(p_meeting)
     and (exists (select 1 from public.meeting_managers mm
                   where mm.meeting_id = p_meeting and mm.user_id = (select auth.uid()) and mm.is_primary)
          or not public.has_primary_manager(p_meeting, (select m.org_node_id from public.meetings m where m.id = p_meeting)));
$$;

create function public.is_meeting_editor(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_session_valid()
     and public.is_workflow_user()
     and exists (select 1 from public.meeting_access a join public.meetings m on m.id = a.meeting_id
                  where a.meeting_id = p_meeting and a.user_id = (select auth.uid()) and a.can_edit and m.deleted_at is null);
$$;

create or replace function public.can_manage_meeting(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select public.can_manage_access(m.id)
        or public.is_meeting_editor(m.id)
        or (m.deleted_at is null
            and m.classification <> 'rahasia'
            and public.is_session_valid()
            and public.my_role() in ('direktur_unit', 'manager', 'kepala_divisi')
            and m.org_node_id in (select public.my_org_scope())
            and not public.has_primary_manager(m.id, m.org_node_id))
      from public.meetings m
     where m.id = p_meeting
  ), false);
$$;

drop function public.meeting_grant_access(uuid, uuid, text);

create function public.meeting_grant_access(p_meeting uuid, p_user uuid, p_note text, p_can_edit boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m   public.meetings;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_edit boolean := coalesce(p_can_edit, false);
begin
  if v_uid is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;
  if not public.can_manage_access(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select * into v_m from public.meetings where id = p_meeting for update;

  if not public.can_manage_access(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  if p_user is null or not exists (select 1 from public.profiles p where p.id = p_user and p.is_active) then
    raise exception 'Pengguna harus aktif.' using errcode = '22023';
  end if;
  if v_edit and exists (select 1 from public.profiles p where p.id = p_user and p.role = 'super_admin') then
    raise exception 'Super Admin hanya dapat diberi akses baca.' using errcode = '22023';
  end if;
  if exists (select 1 from public.meeting_managers mm where mm.meeting_id = p_meeting and mm.user_id = p_user
              and public.is_eligible_manager(mm.user_id, v_m.org_node_id)) then
    raise exception 'Penanggung jawab rapat sudah memiliki akses.' using errcode = '22023';
  end if;
  if exists (select 1 from public.meeting_access a where a.meeting_id = p_meeting and a.user_id = p_user) then
    raise exception 'Pengguna ini sudah memiliki izin akses.' using errcode = '22023';
  end if;
  if char_length(coalesce(v_note, '')) > 300 then
    raise exception 'Catatan maksimal 300 karakter.' using errcode = '22023';
  end if;

  insert into public.meeting_access (meeting_id, user_id, granted_by, note, can_edit) values (p_meeting, p_user, v_uid, v_note, v_edit);

  if v_edit then
    perform public.write_audit('Beri izin edit', 'Rapat', public.meeting_label(v_m.classification, v_m.title), 'Izin edit rapat diberikan.');
  end if;

  perform public.notify_meeting(p_meeting, array[p_user], 'undangan',
    'Anda diberi akses ' || case when v_edit then 'edit ' else '' end || 'ke rapat "' || v_m.title || '".');
end;
$$;
revoke all on function public.meeting_grant_access(uuid, uuid, text, boolean) from public, anon;
grant execute on function public.meeting_grant_access(uuid, uuid, text, boolean) to authenticated;

create or replace function public.meeting_add_manager(p_meeting uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m   public.meetings;
begin
  if v_uid is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;
  if not public.is_primary_manager(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select * into v_m from public.meetings where id = p_meeting for update;

  if not public.is_primary_manager(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  if p_user is null or not public.is_eligible_manager(p_user, v_m.org_node_id) then
    raise exception 'Penanggung jawab harus pengelola aktif yang cakupannya meliputi rapat.' using errcode = '22023';
  end if;
  if exists (select 1 from public.meeting_managers mm where mm.meeting_id = p_meeting and mm.user_id = p_user) then
    raise exception 'Pengguna ini sudah menjadi penanggung jawab.' using errcode = '22023';
  end if;

  insert into public.meeting_managers (meeting_id, user_id, assigned_by) values (p_meeting, p_user, v_uid);
  delete from public.meeting_access a where a.meeting_id = p_meeting and a.user_id = p_user;

  perform public.notify_meeting(p_meeting, array[p_user], 'undangan', 'Anda ditetapkan sebagai penanggung jawab rapat "' || v_m.title || '".');
end;
$$;

create or replace function public.meeting_remove_manager(p_meeting uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m   public.meetings;
begin
  if v_uid is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;
  if not public.is_primary_manager(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select * into v_m from public.meetings where id = p_meeting for update;

  if not public.is_primary_manager(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  if p_user = v_uid then
    raise exception 'Anda tidak dapat mencabut diri sendiri. Alihkan penanggung jawab utama lebih dahulu.' using errcode = '22023';
  end if;
  if exists (select 1 from public.meeting_managers mm where mm.meeting_id = p_meeting and mm.user_id = p_user and mm.is_primary
              and public.is_eligible_manager(mm.user_id, v_m.org_node_id)) then
    raise exception 'Penanggung jawab utama tidak dapat dicabut.' using errcode = '22023';
  end if;

  delete from public.meeting_managers mm where mm.meeting_id = p_meeting and mm.user_id = p_user;

  if not found then
    raise exception 'Penanggung jawab tidak ditemukan.' using errcode = 'P0002';
  end if;
  if not public.has_eligible_manager(p_meeting, v_m.org_node_id) then
    raise exception 'Rapat Rahasia harus selalu memiliki penanggung jawab aktif. Alihkan tanggung jawab lebih dahulu.' using errcode = 'YP002';
  end if;
end;
$$;

create or replace function public.meeting_transfer_manager(p_meeting uuid, p_from uuid, p_to uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m   public.meetings;
  v_was_primary boolean;
begin
  if v_uid is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;
  if not public.is_primary_manager(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select * into v_m from public.meetings where id = p_meeting for update;

  if not public.is_primary_manager(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  if p_to is null or not public.is_eligible_manager(p_to, v_m.org_node_id) then
    raise exception 'Penanggung jawab harus pengelola aktif yang cakupannya meliputi rapat.' using errcode = '22023';
  end if;
  if exists (select 1 from public.meeting_managers mm where mm.meeting_id = p_meeting and mm.user_id = p_to) then
    raise exception 'Pengguna ini sudah menjadi penanggung jawab.' using errcode = '22023';
  end if;

  select mm.is_primary into v_was_primary from public.meeting_managers mm where mm.meeting_id = p_meeting and mm.user_id = p_from;

  if not found then
    raise exception 'Penanggung jawab tidak ditemukan.' using errcode = 'P0002';
  end if;

  insert into public.meeting_managers (meeting_id, user_id, assigned_by) values (p_meeting, p_to, v_uid);
  delete from public.meeting_managers mm where mm.meeting_id = p_meeting and mm.user_id = p_from;
  delete from public.meeting_access a where a.meeting_id = p_meeting and a.user_id = p_to;

  if v_was_primary then
    update public.meeting_managers mm set is_primary = false where mm.meeting_id = p_meeting and mm.is_primary;
    update public.meeting_managers mm set is_primary = true where mm.meeting_id = p_meeting and mm.user_id = p_to;
  end if;

  perform public.notify_meeting(p_meeting, array[p_to], 'undangan', 'Anda ditetapkan sebagai penanggung jawab rapat "' || v_m.title || '".');
end;
$$;

-- Alihkan peran utama (ke penanggung jawab lain atau penerima akses yang layak). Yang lama tetap penanggung jawab lain.
create function public.meeting_set_primary(p_meeting uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m   public.meetings;
begin
  if v_uid is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;
  if not public.is_primary_manager(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select * into v_m from public.meetings where id = p_meeting for update;

  if not public.is_primary_manager(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  if p_user is null or not public.is_eligible_manager(p_user, v_m.org_node_id) then
    raise exception 'Penanggung jawab harus pengelola aktif yang cakupannya meliputi rapat.' using errcode = '22023';
  end if;
  if exists (select 1 from public.meeting_managers mm where mm.meeting_id = p_meeting and mm.user_id = p_user and mm.is_primary) then
    raise exception 'Pengguna ini sudah menjadi penanggung jawab utama.' using errcode = '22023';
  end if;

  insert into public.meeting_managers (meeting_id, user_id, assigned_by) values (p_meeting, p_user, v_uid)
  on conflict (meeting_id, user_id) do nothing;
  delete from public.meeting_access a where a.meeting_id = p_meeting and a.user_id = p_user;
  update public.meeting_managers mm set is_primary = false where mm.meeting_id = p_meeting and mm.is_primary;
  update public.meeting_managers mm set is_primary = true where mm.meeting_id = p_meeting and mm.user_id = p_user;

  perform public.write_audit('Alihkan penanggung jawab utama', 'Rapat', public.meeting_label(v_m.classification, v_m.title),
    'Penanggung jawab utama dialihkan.');
  perform public.notify_meeting(p_meeting, array[p_user], 'undangan', 'Anda ditetapkan sebagai penanggung jawab utama rapat "' || v_m.title || '".');
end;
$$;
revoke all on function public.meeting_set_primary(uuid, uuid) from public, anon;
grant execute on function public.meeting_set_primary(uuid, uuid) to authenticated;

-- Penerima akses yang layak dijadikan penanggung jawab (untuk menampilkan tombol); hanya untuk penanggung jawab utama.
create function public.meeting_eligible_grantees(p_meeting uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select a.user_id
    from public.meeting_access a
    join public.meetings m on m.id = a.meeting_id
   where a.meeting_id = p_meeting and public.is_primary_manager(p_meeting) and public.is_eligible_manager(a.user_id, m.org_node_id);
$$;
revoke all on function public.meeting_eligible_grantees(uuid) from public, anon;
grant execute on function public.meeting_eligible_grantees(uuid) to authenticated;

revoke all on function public.has_primary_manager(uuid, uuid), public.is_primary_manager(uuid), public.is_meeting_editor(uuid),
  public.meeting_managers_primary_default(), public.meeting_managers_primary_succeed() from public, anon, authenticated;
grant execute on function public.is_primary_manager(uuid) to authenticated;

-- Formulir ubah rapat memerlukan daftar orang: editor (izin edit) mendapat daftar yang sama dengan pengelola.
create or replace function public.assignable_people()
returns table (id uuid, full_name text, position_label text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (public.is_session_valid() and public.is_workflow_user()
          and (public.my_role() in ('direktur_unit', 'manager', 'kepala_divisi')
               or exists (select 1 from public.meeting_access a where a.user_id = (select auth.uid()) and a.can_edit))) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  return query
    select p.id, p.full_name, public.person_position_label(p.id)
      from public.profiles p
     where p.is_active and p.role <> 'super_admin'
     order by p.full_name, p.id;
end;
$$;

create or replace function public.assignable_people_nodes()
returns table (user_id uuid, org_node_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (public.is_session_valid() and public.is_workflow_user()
          and (public.my_role() in ('direktur_unit', 'manager', 'kepala_divisi')
               or exists (select 1 from public.meeting_access a where a.user_id = (select auth.uid()) and a.can_edit))) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  return query
    select ua.user_id, ua.org_node_id
      from public.user_assignments ua join public.profiles p on p.id = ua.user_id
     where p.is_active and p.role <> 'super_admin';
end;
$$;

-- ---------------------------------------------------------------------
-- Notifikasi pengajuan dan penyerahan. Jenis 'permintaan' tidak terikat baris rapat (penerimanya bisa tidak berhak
-- melihat rapat itu), jadi hanya penerima yang membacanya.
-- ---------------------------------------------------------------------
alter table public.notifications drop constraint notifications_entity_type_check;
alter table public.notifications add constraint notifications_entity_type_check check (entity_type in ('meeting', 'minute', 'action', 'akses'));
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in
  ('undangan', 'pengingat', 'dibatalkan', 'notulen-review', 'notulen-revisi', 'notulen-disetujui', 'tugas-baru', 'verifikasi',
   'tugas-selesai', 'deadline', 'terlambat', 'tindak-lanjut-kosong', 'permintaan'));
alter table public.notifications drop constraint notifications_target_check;
alter table public.notifications add constraint notifications_target_check check (
  case entity_type
    when 'action' then action_id is not null and meeting_id is null
    when 'akses' then action_id is null and meeting_id is null
    else meeting_id is not null and action_id is null
  end);

alter policy "notifications_select_own" on public.notifications
  using (recipient_id = (select auth.uid())
         and case when entity_type = 'akses' then true
                  when action_id is not null then exists (select 1 from public.action_items a where a.id = notifications.action_id)
                  else exists (select 1 from public.meetings m where m.id = notifications.meeting_id) end);

create function public.notify_request(p_recipients uuid[], p_message text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (recipient_id, kind, entity_type, message)
  select distinct u, 'permintaan', 'akses', left(p_message, 2000)
    from unnest(coalesce(p_recipients, '{}')) as u
    join public.profiles p on p.id = u and p.is_active
   where u is distinct from (select auth.uid());
$$;

create function public.temp_access_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform public.notify_request(
      array(select p.id from public.profiles p where p.role = 'super_admin' and p.is_active),
      'Ada permintaan akses sementara yang menunggu keputusan Anda.');
  elsif new.status is distinct from old.status then
    if new.status = 'approved' then
      perform public.notify_request(array[new.requester_id],
        'Permintaan akses sementara Anda disetujui. Akses hanya baca sampai '
        || to_char(new.expires_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI') || ' WIB.');
    elsif new.status = 'rejected' then
      perform public.notify_request(array[new.requester_id], 'Permintaan akses sementara Anda ditolak.');
    elsif new.status = 'revoked' then
      perform public.notify_request(array[new.requester_id], 'Akses sementara Anda sudah dicabut.');
    end if;
  end if;

  return null;
end;
$$;
create trigger temp_access_notify after insert or update of status on public.temp_access
  for each row execute function public.temp_access_notify();

create function public.draft_handoffs_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text;
  v_managers uuid[];
begin
  select m.title into v_title from public.meetings m where m.id = new.meeting_id;
  v_managers := array(select mm.user_id from public.meeting_managers mm join public.meetings m on m.id = mm.meeting_id
                       where mm.meeting_id = new.meeting_id and public.is_eligible_manager(mm.user_id, m.org_node_id));

  if tg_op = 'INSERT' then
    perform public.notify_request(v_managers, 'Ada penyerahan draf perubahan rapat "' || v_title || '" yang menunggu Anda di Dasbor.');
  elsif new.status is distinct from old.status then
    if new.status = 'accepted' then
      perform public.notify_request(array[new.sender_id], 'Penyerahan draf Anda diterima oleh pengelola rapat.');
    elsif new.status = 'rejected' then
      perform public.notify_request(array[new.sender_id], 'Penyerahan draf Anda ditolak oleh pengelola rapat. Lihat catatannya di Dasbor.');
    elsif new.status = 'withdrawn' then
      perform public.notify_request(v_managers, 'Penyerahan draf perubahan rapat "' || v_title || '" ditarik oleh pengirimnya.');
    end if;
  end if;

  return null;
end;
$$;
create trigger draft_handoffs_notify after insert or update of status on public.draft_handoffs
  for each row execute function public.draft_handoffs_notify();

revoke all on function public.notify_request(uuid[], text), public.temp_access_notify(), public.draft_handoffs_notify()
  from public, anon, authenticated;

-- Diisi PALING AKHIR: pembaruan baris memicu pemeriksaan tertunda (meeting_managers_keep_one), dan selama pemeriksaan itu
-- menunggu, perubahan struktur tabel ditolak PostgreSQL (55006).
-- Data lama: utama = pembuat bila ia penanggung jawab, selain itu yang layak dan paling lama.
update public.meeting_managers mm set is_primary = true
 where (mm.meeting_id, mm.user_id) in (
   select distinct on (x.meeting_id) x.meeting_id, x.user_id
     from public.meeting_managers x
     join public.meetings m on m.id = x.meeting_id
    order by x.meeting_id, (x.user_id is not distinct from m.created_by) desc,
             public.is_eligible_manager(x.user_id, m.org_node_id) desc, x.created_at, x.user_id);

commit;

-- =====================================================================
-- ROLLBACK (manual): hapus pemicu dan fungsi baru; jalankan ulang fungsi rapat dari 20261129000000; kembalikan batasan dan
-- kebijakan notifications (20261124000000, 20261202000000, 20261222000000); drop column is_primary, can_edit.
-- =====================================================================
