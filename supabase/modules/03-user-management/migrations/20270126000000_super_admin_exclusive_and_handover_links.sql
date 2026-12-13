-- =====================================================================
-- Keputusan pemilik 2026-12-13:
--  * Akun yang menjadi Super Admin melepas SEMUA jabatan dan penunjukan lain (penugasan, wakil penyetuju, wakil pengusul, Auditor), dan tidak dapat
--    diberi jabatan selama masih Super Admin. Pekerjaan yang masih berjalan harus diserahkan lebih dulu.
--  * Permintaan menyelesaikan pekerjaan sebelum akun dihapus membawa tombol ke setiap rapat dan tindak lanjut yang dimaksud.
-- =====================================================================

begin;

create function public.profiles_super_admin_exclusive()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_open text;
begin
  if new.role = 'super_admin' and old.role is distinct from 'super_admin' then
    select string_agg(w.total || ' ' || w.kind, ', ') into v_open from public.account_open_work(new.id) w;
    if v_open is not null then
      raise exception 'Akun ini belum dapat menjadi Super Admin. Selesaikan atau serahkan dulu: %.', v_open using errcode = 'YP409';
    end if;
    delete from public.user_assignments where user_id = new.id;
    delete from public.approval_delegates where user_id = new.id;
    delete from public.approval_unit_delegates where user_id = new.id;
    delete from public.audit_viewers where user_id = new.id;
    -- Penghapusan penugasan di atas dapat menyelaraskan role; Super Admin tetap menang.
    new.role := 'super_admin';
  end if;
  return new;
end;
$$;

create function public.user_assignments_no_super_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.profiles p where p.id = new.user_id and p.role = 'super_admin') then
    raise exception 'Akun Super Admin tidak dapat memegang jabatan. Cabut Super Admin lebih dulu.' using errcode = '22023';
  end if;
  return new;
end;
$$;

revoke all on function public.profiles_super_admin_exclusive(), public.user_assignments_no_super_admin() from public, anon, authenticated;

-- Data yang sudah ada: akun Super Admin melepas jabatan dan penunjukannya (riwayat penugasan tetap tercatat).
delete from public.user_assignments ua using public.profiles p where p.id = ua.user_id and p.role = 'super_admin';
delete from public.approval_delegates d using public.profiles p where p.id = d.user_id and p.role = 'super_admin';
delete from public.approval_unit_delegates d using public.profiles p where p.id = d.user_id and p.role = 'super_admin';
delete from public.audit_viewers v using public.profiles p where p.id = v.user_id and p.role = 'super_admin';

create trigger profiles_super_admin_exclusive before update of role on public.profiles
  for each row execute function public.profiles_super_admin_exclusive();

create trigger user_assignments_no_super_admin before insert or update on public.user_assignments
  for each row execute function public.user_assignments_no_super_admin();

create or replace function public.admin_ask_handover(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_list  text;
  v_links jsonb;
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  select string_agg(w.total || ' ' || w.kind, ', ') into v_list from public.account_open_work(p_user) w;
  if v_list is null then
    raise exception 'Tidak ada pekerjaan yang masih berjalan pada akun ini.' using errcode = '22023';
  end if;

  -- Tombol hanya terlihat oleh pemilik akun (RLS notifikasi), yang memang berhak melihat pekerjaannya.
  select coalesce(jsonb_agg(jsonb_build_object('label', left(x.label, 120), 'href', x.href)), '[]'::jsonb) into v_links
    from (
      select 'Ganti pemimpin: ' || m.title as label, '/meetings/' || m.id::text as href, 1 as ord from public.meetings m
       where m.leader_id = p_user and m.deleted_at is null and m.status in ('dijadwalkan', 'berlangsung')
      union
      select 'Alihkan tanggung jawab: ' || m.title, '/meetings/' || m.id::text, 2 from public.meeting_managers mm join public.meetings m on m.id = mm.meeting_id
       where mm.user_id = p_user and mm.is_primary and m.deleted_at is null and m.status in ('dijadwalkan', 'berlangsung') and m.leader_id is distinct from p_user
      union
      select 'Selesaikan tugas: ' || a.title, '/action-items/' || a.id::text, 3 from public.action_items a where a.pic_id = p_user and a.status not in ('selesai', 'dibatalkan')
      union
      select 'Verifikasi tugas: ' || a.title, '/action-items/' || a.id::text, 4 from public.action_items a
       where a.verifier_id = p_user and a.pic_id is distinct from p_user and a.status not in ('selesai', 'dibatalkan')
      order by ord, label
      limit 12
    ) x;

  perform public.notify_links(array[p_user], 'Selesaikan pekerjaan Anda sebelum akun dihapus',
    'Akun Anda akan dihapus. Selesaikan atau serahkan lebih dulu: ' || v_list || '.', v_links);
  perform public.write_audit('Minta serah terima', 'Pengguna', (select p.full_name from public.profiles p where p.id = p_user), 'Diminta menyelesaikan atau menyerahkan: ' || v_list || '.');
end;
$$;

commit;

-- =====================================================================
-- ROLLBACK (manual): jalankan ulang admin_ask_handover dari 20270124000000; lalu begin; drop trigger profiles_super_admin_exclusive on public.profiles;
--   drop trigger user_assignments_no_super_admin on public.user_assignments; drop function public.profiles_super_admin_exclusive(), public.user_assignments_no_super_admin(); commit;
--   Penugasan yang dilepas dari akun Super Admin tidak dipulihkan otomatis (riwayatnya ada di user_assignment_history).
-- =====================================================================
