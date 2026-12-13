-- =====================================================================
-- Performa (pengukuran 2026-12-13): action_people() dimuat di setiap halaman alur rapat. Penjaganya memeriksa hak pada SEMUA rapat satu per satu
-- (hingga ~1,7 detik bagi sebagian Manager). Hak membuat tugas dari rapat hanya mungkin bagi yang tercatat pada rapat itu (pimpinan, notulis,
-- penanggung jawab, atau penerima izin edit), jadi hanya rapat itu yang diperiksa. Aturan hak aksesnya TIDAK berubah (diuji identik).
-- =====================================================================

begin;

create or replace function public.action_people()
returns table (id uuid, full_name text, position_label text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_mine uuid[];
  v_ok   boolean := false;
begin
  if public.is_workflow_user() then
    v_ok := public.can_create_action(null);
    if not v_ok then
      -- Rapat tempat pengguna tercatat: syarat perlu untuk can_create_action/can_manage_meeting.
      v_mine := array(
        select m.id from public.meetings m
         where m.deleted_at is null
           and (m.leader_id = v_uid or m.notetaker_id = v_uid
                or m.id in (select mm.meeting_id from public.meeting_managers mm where mm.user_id = v_uid)
                or m.id in (select ma.meeting_id from public.meeting_access ma where ma.user_id = v_uid and ma.can_edit)));
      v_ok := exists (select 1 from unnest(v_mine) x where public.can_create_action(x))
              or exists (select 1 from public.action_items a
                          where (a.verifier_id = v_uid or a.meeting_id = any (v_mine)) and public.can_manage_action(a.id));
    end if;
  end if;

  if not v_ok then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  return query
    select p.id, p.full_name, public.person_position_label(p.id)
      from public.profiles p
     where p.is_active and p.role <> 'super_admin'
     order by p.full_name, p.id;
end;
$$;

commit;

-- =====================================================================
-- ROLLBACK (manual): jalankan ulang action_people dari 20261206000000.
-- =====================================================================
