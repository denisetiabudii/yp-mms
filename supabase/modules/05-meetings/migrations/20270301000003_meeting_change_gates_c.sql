-- Persetujuan penanggung jawab utama, bagian 4 dari 4 (pagar YP003 pada fungsi yang sudah ada; disalin dari definisi terbarunya, hanya pemeriksaan YP003 yang ditambahkan).
-- Dipecah dari 20270301000000 supaya setiap berkas cukup kecil untuk dikirim lewat jembatan persetujuan. Prasyarat: 20270301000000 sampai 20270301000002.

create or replace function public.meeting_set_notetaker(p_meeting uuid, p_expected_version integer, p_notetaker uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m   public.meetings;
  v_new integer;
begin
  if v_uid is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;
  if not public.can_manage_meeting(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if public.meeting_approval_bound(p_meeting) then
    raise exception 'Perubahan ini memerlukan persetujuan penanggung jawab utama.' using errcode = 'YP003';
  end if;

  select * into v_m from public.meetings where id = p_meeting for update;

  -- Wewenang diperiksa LAGI setelah baris terkunci: tanggung jawab dapat dicabut selagi permintaan ini menunggu.
  if not public.can_manage_meeting(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  if v_m.status = 'dibatalkan' then
    raise exception 'Rapat ini sudah dibatalkan.' using errcode = '55000';
  end if;
  if p_expected_version is distinct from v_m.row_version then
    raise exception 'Data rapat sudah berubah oleh pengguna lain. Muat ulang lalu coba lagi.' using errcode = 'YP001';
  end if;

  perform public.meeting_assert_active(p_notetaker, 'Notulis');

  if p_notetaker is not null then
    -- Sama dengan pilihan di layar, tetapi kini ditegakkan database (celah B5 pada panduan uji serangan).
    if exists (select 1 from public.profiles p where p.id = p_notetaker and p.role in ('ceo', 'super_admin')) then
      raise exception 'CEO dan Super Admin tidak dapat menjadi notulis.' using errcode = '22023';
    end if;
    if not public.user_in_meeting_scope(p_notetaker, v_m.org_node_id) then
      raise exception 'Notulis harus berada di unit rapat ini, di bawahnya, atau di tingkat atasnya.' using errcode = '22023';
    end if;
    if v_m.classification <> 'umum'
       and not exists (select 1 from public.meeting_participants mp where mp.meeting_id = p_meeting and mp.user_id = p_notetaker) then
      raise exception 'Pada rapat Internal dan Rahasia, notulis dipilih dari peserta yang sudah diundang.' using errcode = '22023';
    end if;
  end if;

  if p_notetaker is not distinct from v_m.notetaker_id then
    raise exception 'Notulis tidak berubah.' using errcode = '22023';
  end if;

  update public.meetings set notetaker_id = p_notetaker where id = p_meeting returning row_version into v_new;

  if p_notetaker is not null then
    insert into public.meeting_participants (meeting_id, user_id)
    values (p_meeting, p_notetaker)
    on conflict (meeting_id, user_id) do nothing;
  end if;

  perform public.write_audit(
    'Ubah', 'Rapat', public.meeting_label(v_m.classification, v_m.title),
    case when p_notetaker is null then 'Notulis dihapus dari rapat.' else 'Notulis ditetapkan.' end,
    jsonb_build_array(
      jsonb_build_object('field', 'ID rapat', 'before', null, 'after', p_meeting::text),
      jsonb_build_object('field', 'Notulis', 'before', null, 'after', 'diubah')
    )
  );

  perform public.notify_meeting(p_meeting, array[p_notetaker], 'undangan', 'Anda ditetapkan sebagai notulis rapat "' || v_m.title || '".');

  return v_new;
end;
$$;

create or replace function public.meeting_replace_absent_leader(p_meeting uuid, p_expected_version integer, p_leader uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m   public.meetings;
  v_new integer;
begin
  if v_uid is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;

  select * into v_m from public.meetings where id = p_meeting for update;

  if not public.can_manage_meeting(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if public.meeting_approval_bound(p_meeting) then
    raise exception 'Perubahan ini memerlukan persetujuan penanggung jawab utama.' using errcode = 'YP003';
  end if;
  if v_m.status = 'dibatalkan' then
    raise exception 'Rapat ini sudah dibatalkan.' using errcode = '55000';
  end if;
  if p_expected_version is distinct from v_m.row_version then
    raise exception 'Data rapat sudah berubah oleh pengguna lain. Muat ulang lalu coba lagi.' using errcode = 'YP001';
  end if;
  if v_m.classification <> 'rahasia' or v_m.leader_id is null or not public.attendance_absent(p_meeting, v_m.leader_id) then
    raise exception 'Penggantian ini hanya untuk rapat Rahasia yang pimpinannya tercatat tidak hadir.' using errcode = '55000';
  end if;
  if exists (select 1 from public.meeting_minutes mm where mm.meeting_id = p_meeting and mm.status = 'disetujui') then
    raise exception 'Notulen sudah disetujui.' using errcode = '55000';
  end if;

  perform public.meeting_assert_active(p_leader, 'Pimpinan rapat');

  if not public.attendance_confirmed(p_meeting, p_leader) then
    raise exception 'Pimpinan pengganti harus peserta yang tercatat hadir dan sudah divalidasi.' using errcode = '22023';
  end if;

  update public.meetings set leader_id = p_leader where id = p_meeting returning row_version into v_new;

  perform public.write_audit(
    'Ubah', 'Rapat', public.meeting_label(v_m.classification, v_m.title), 'Pimpinan rapat yang tidak hadir diganti.',
    jsonb_build_array(jsonb_build_object('field', 'ID rapat', 'before', null, 'after', p_meeting::text))
  );
  perform public.notify_meeting(p_meeting, array[p_leader], 'undangan', 'Anda ditetapkan sebagai pimpinan rapat "' || v_m.title || '".');

  return v_new;
end;
$$;

create or replace function public.meeting_grant_access(p_meeting uuid, p_user uuid, p_note text, p_can_edit boolean default false)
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
  if public.meeting_approval_bound(p_meeting) then
    raise exception 'Perubahan ini memerlukan persetujuan penanggung jawab utama.' using errcode = 'YP003';
  end if;

  select * into v_m from public.meetings where id = p_meeting for update;

  if not public.can_manage_access(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  if p_user is null or not exists (select 1 from public.profiles p where p.id = p_user and p.is_active) then
    raise exception 'Pengguna harus aktif.' using errcode = '22023';
  end if;
  if exists (select 1 from public.profiles p where p.id = p_user and p.role = 'super_admin')
     and not public.admin_covers_meeting_node(p_user, v_m.org_node_id) then
    raise exception 'Super Admin unit lain tidak dapat diberi akses ke rapat ini.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_user and p.role = 'super_admin')
     and not public.user_in_meeting_scope(p_user, v_m.org_node_id) then
    raise exception 'Pengguna di luar unit rapat ini tidak dapat diberi akses.' using errcode = '22023';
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

create or replace function public.meeting_revoke_access(p_meeting uuid, p_user uuid)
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
  if not public.can_manage_access(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if public.meeting_approval_bound(p_meeting) then
    raise exception 'Perubahan ini memerlukan persetujuan penanggung jawab utama.' using errcode = 'YP003';
  end if;

  select * into v_m from public.meetings where id = p_meeting for update;

  if not public.can_manage_access(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  delete from public.meeting_access a where a.meeting_id = p_meeting and a.user_id = p_user;

  if not found then
    raise exception 'Izin akses tidak ditemukan.' using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.meeting_set_scope_nodes(p_meeting uuid, p_nodes uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_m     public.meetings;
  v_nodes uuid[] := coalesce((select array_agg(distinct n) from unnest(coalesce(p_nodes, '{}')) n), '{}');
begin
  if (select auth.uid()) is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;
  if not public.can_manage_meeting(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if public.meeting_approval_bound(p_meeting) then
    raise exception 'Perubahan ini memerlukan persetujuan penanggung jawab utama.' using errcode = 'YP003';
  end if;
  if cardinality(v_nodes) > 50 then
    raise exception 'Terlalu banyak node.' using errcode = '22023';
  end if;

  select * into v_m from public.meetings where id = p_meeting and deleted_at is null for update;

  if not found then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;
  if v_m.classification = 'rahasia' and cardinality(v_nodes) > 0 then
    raise exception 'Rapat Rahasia tidak memakai cakupan node.' using errcode = '22023';
  end if;
  if v_m.scope_nodes = v_nodes then
    return;
  end if;
  if cardinality(v_nodes) > 0 and exists (select 1 from unnest(v_nodes) s(id) join public.org_nodes n on n.id = s.id where not n.is_active) then
    raise exception 'Node nonaktif tidak dapat disertakan.' using errcode = '22023';
  end if;

  update public.meetings set scope_nodes = v_nodes where id = p_meeting;

  perform public.write_audit('Ubah cakupan', 'Rapat', public.meeting_label(v_m.classification, v_m.title), 'Node yang disertakan rapat diubah.',
    jsonb_build_array(jsonb_build_object('field', 'Jumlah node disertakan', 'before', cardinality(v_m.scope_nodes)::text, 'after', cardinality(v_nodes)::text)));
end;
$$;

create or replace function public.meeting_advance(p_meeting uuid, p_expected_version integer, p_to public.meeting_status)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m   public.meetings;
  v_new integer;
begin
  if v_uid is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;

  select * into v_m from public.meetings where id = p_meeting for update;

  if not (v_m.leader_id = v_uid or public.can_manage_meeting(p_meeting)) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if v_m.leader_id is distinct from v_uid and public.meeting_approval_bound(p_meeting) then
    raise exception 'Perubahan ini memerlukan persetujuan penanggung jawab utama.' using errcode = 'YP003';
  end if;
  if not coalesce((v_m.status = 'dijadwalkan' and p_to = 'berlangsung') or (v_m.status = 'berlangsung' and p_to = 'selesai'), false) then
    raise exception 'Perubahan status rapat tidak diizinkan dari status saat ini.' using errcode = '55000';
  end if;
  if p_expected_version is distinct from v_m.row_version then
    raise exception 'Data rapat sudah berubah oleh pengguna lain. Muat ulang lalu coba lagi.' using errcode = 'YP001';
  end if;

  update public.meetings set status = p_to where id = p_meeting returning row_version into v_new;

  perform public.write_audit(
    'Ubah', 'Rapat', public.meeting_label(v_m.classification, v_m.title),
    case when p_to = 'berlangsung' then 'Rapat dimulai.' else 'Rapat diselesaikan.' end,
    jsonb_build_array(
      jsonb_build_object('field', 'ID rapat', 'before', null, 'after', p_meeting::text),
      jsonb_build_object('field', 'Status', 'before', v_m.status::text, 'after', p_to::text)
    )
  );

  return v_new;
end;
$$;

create or replace function public.meeting_confirm_attendance(p_meeting uuid, p_user uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m   public.meetings;
  v_n   integer;
begin
  if v_uid is null or not public.can_view_meeting(p_meeting) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;
  if not public.can_set_attendance(p_meeting) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if public.meeting_approval_bound(p_meeting) then
    raise exception 'Perubahan ini memerlukan persetujuan penanggung jawab utama.' using errcode = 'YP003';
  end if;

  select * into v_m from public.meetings where id = p_meeting for update;

  if v_m.status = 'dibatalkan' then
    raise exception 'Rapat ini sudah dibatalkan.' using errcode = '55000';
  end if;
  if exists (select 1 from public.meeting_minutes mm where mm.meeting_id = p_meeting and mm.status = 'disetujui') then
    raise exception 'Notulen sudah disetujui sehingga daftar hadir terkunci.' using errcode = '55000';
  end if;

  update public.meeting_participants
     set attendance_confirmed_by = v_uid, attendance_confirmed_at = now()
   where meeting_id = p_meeting and attendance_status in ('Hadir', 'Online', 'Terlambat') and attendance_confirmed_at is null
     and (p_user is null or user_id = p_user)
     and public.can_manage_attendance_of(p_meeting, user_id);
  get diagnostics v_n = row_count;

  if v_n = 0 then
    if p_user is not null and exists (select 1 from public.meeting_participants mp
                                       where mp.meeting_id = p_meeting and mp.user_id = p_user
                                         and mp.attendance_status in ('Hadir', 'Online', 'Terlambat') and mp.attendance_confirmed_at is null) then
      raise exception 'Hanya penanggung jawab utama yang dapat mengubah kehadiran penanggung jawab lain dan moderator; kehadiran peserta lain diubah penanggung jawab atau moderator.' using errcode = '42501';
    end if;
    raise exception 'Tidak ada kehadiran yang menunggu validasi.' using errcode = 'P0002';
  end if;

  perform public.write_audit(
    'Ubah', 'Kehadiran Rapat', public.meeting_label(v_m.classification, v_m.title), 'Kehadiran divalidasi penanggung jawab.',
    jsonb_build_array(jsonb_build_object('field', 'Kehadiran divalidasi', 'before', null, 'after', v_n::text))
  );

  return v_n;
end;
$$;

-- ROLLBACK (manual): jalankan ulang meeting_set_attendance dan meeting_save_roster (20270227000000), meeting_save (20261209000000), meeting_set_notetaker
-- (20261129000000), meeting_replace_absent_leader (20270220000000), meeting_grant_access (20270223000000), meeting_revoke_access (20261129000000),
-- meeting_set_scope_nodes (20270113000000), meeting_advance (20261122000000); lalu hapus tabel meeting_change_requests dan fungsi meeting_approval_bound,
-- meeting_change_summary, meeting_change_request, meeting_change_decide, meeting_change_cancel, meeting_change_list.
