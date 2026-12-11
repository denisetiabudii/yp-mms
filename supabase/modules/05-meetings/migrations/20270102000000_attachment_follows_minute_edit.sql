-- =====================================================================
-- Lampiran notulen mengikuti hak mengedit notulen (keputusan pemilik 2026-12-11).
-- Menambah dan menghapus lampiran notulen HANYA oleh notulis rapat itu, selama notulennya masih dapat diisi: rapat tidak
-- dibatalkan dan notulen belum diajukan atau disetujui. Pengelola rapat dan pihak lain hanya melihat, mengunduh, dan mencetak.
-- Bukti penyelesaian tugas tidak berubah.
-- =====================================================================

begin;

create or replace function public.attachment_can_add(p_kind text, p_target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_kind
    when 'meeting' then coalesce((
      select m.notetaker_id = (select auth.uid())
             and m.deleted_at is null and m.status <> 'dibatalkan'
             and not exists (select 1 from public.meeting_minutes mm where mm.meeting_id = m.id and mm.status in ('menunggu_review', 'disetujui'))
        from public.meetings m where m.id = p_target and public.is_workflow_user()), false)
    when 'action' then coalesce((
      select (a.pic_id = (select auth.uid()) or public.can_manage_action(a.id))
             and a.status not in ('selesai', 'dibatalkan')
        from public.action_items a where a.id = p_target and public.is_workflow_user()), false)
    else false end;
$$;

create or replace function public.attachment_list(p_kind text, p_target uuid)
returns table (id uuid, kind text, file_name text, mime_type text, size_bytes bigint, uploaded_by_name text, created_at timestamptz, can_remove boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.kind, a.file_name, a.mime_type, a.size_bytes, p.full_name, a.created_at,
         case when a.meeting_id is not null
              then public.attachment_can_add('meeting', a.meeting_id)
              else (a.uploaded_by = (select auth.uid()) or public.attachment_can_add('action', a.action_id)) end
    from public.attachments a join public.profiles p on p.id = a.uploaded_by
   where a.deleted_at is null and (select public.is_session_valid())
     and ((p_kind = 'meeting' and a.meeting_id = p_target and public.can_view_meeting(p_target))
          or (p_kind = 'action' and a.action_id = p_target and public.can_view_action(p_target)))
   order by a.created_at;
$$;

create or replace function public.attachment_remove(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.attachments;
begin
  if v_uid is null or not public.is_session_valid() or not public.is_workflow_user() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select * into v_row from public.attachments a where a.id = p_id and a.deleted_at is null for update;

  if not found then
    raise exception 'Berkas tidak ditemukan.' using errcode = 'P0002';
  end if;
  -- Lampiran notulen: hanya yang boleh menambah (notulis, selama notulen dapat diisi). Bukti tugas: pengunggah atau pengelola.
  if not (case when v_row.meeting_id is not null
               then public.attachment_can_add('meeting', v_row.meeting_id)
               else public.attachment_can_add('action', v_row.action_id)
                    and (v_row.uploaded_by = v_uid or public.can_manage_meeting((select a.meeting_id from public.action_items a where a.id = v_row.action_id))) end) then
    raise exception 'Tidak berwenang menghapus berkas ini.' using errcode = '42501';
  end if;

  update public.attachments set deleted_at = now(), deleted_by = v_uid where id = p_id;
  perform public.write_audit('Hapus', 'Lampiran', case when v_row.meeting_id is not null then 'Lampiran notulen' else 'Bukti tugas' end,
    'Berkas dihapus dari daftar (' || left(coalesce(v_row.meeting_id, v_row.action_id)::text, 8) || ').');
end;
$$;

-- Jabatan saja tidak memberi hak mengubah rapat (keputusan pemilik 2026-12-11): mengelola/mengedit rapat hanya untuk penanggung
-- jawab yang layak atau pemegang izin edit dari pemilik rapat. Cadangan lama (direktur/manager/kepala divisi dalam cakupan saat
-- rapat tanpa penanggung jawab layak) dihapus. Melihat rapat tetap menurut jabatan dan penugasan (can_view_meeting_ctx, tidak berubah).
create or replace function public.can_manage_meeting(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select public.can_manage_access(m.id) or public.is_meeting_editor(m.id)
      from public.meetings m
     where m.id = p_meeting
  ), false);
$$;

commit;

-- =====================================================================
-- ROLLBACK (manual): jalankan ulang attachment_can_add, attachment_list, attachment_remove dari 20261216000000_attachments.sql, dan can_manage_meeting dari 20261228000000_primary_manager_edit_grants.sql.
-- =====================================================================
