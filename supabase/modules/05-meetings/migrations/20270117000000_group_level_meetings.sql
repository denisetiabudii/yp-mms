-- =====================================================================
-- Rapat tingkat grup (sisa Tahap E/F). Selama ini rapat harus dimiliki unit, departemen, atau divisi; grup induk tidak dapat memiliki rapat, padahal
-- grup perlu rapat lintas unit (rancangan 3.7: "rapat tingkat grup dapat menyertakan semua unit atau sebagian unit beserta departemen dan divisinya").
--  * meetings_guard: node pemilik rapat boleh bertipe grup (tetap harus aktif).
--  * can_create_meeting_at: node grup ikut diperbolehkan. Hak membuatnya tidak berubah: role pengelola (Direktur/Mudir, Manager, Kepala Divisi/Koordinator)
--    dengan node itu dalam cakupan role-nya, yaitu yang BERTUGAS di grup dengan jabatan tersebut. CEO tidak otomatis boleh (sama seperti di unit).
--  * Tidak ada perubahan lain: nomor rapat memakai kode "GRP" (sudah ada), cakupan node (meeting_set_scope_nodes) memilih unit/departemen/divisi di bawah grup,
--    Umum dilihat yang bertugas di grup dan node yang disertakan, dan kewajiban tiga pengguna induk tidak berlaku (grup tidak punya induk).
-- =====================================================================

begin;

create or replace function public.meetings_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind public.org_kind;
begin
  if tg_op = 'INSERT' or new.org_node_id is distinct from old.org_node_id then
    select n.kind into v_kind from public.org_nodes n where n.id = new.org_node_id and n.is_active;

    if not found then
      raise exception 'Grup/unit/departemen rapat tidak ditemukan atau nonaktif.';
    end if;
  end if;

  if (tg_op = 'INSERT' or new.leader_id is distinct from old.leader_id)
     and not exists (select 1 from public.profiles p where p.id = new.leader_id and p.is_active) then
    raise exception 'Pimpinan rapat harus pengguna aktif.';
  end if;

  if new.notetaker_id is not null
     and (tg_op = 'INSERT' or new.notetaker_id is distinct from old.notetaker_id)
     and not exists (select 1 from public.profiles p where p.id = new.notetaker_id and p.is_active) then
    raise exception 'Notulis harus pengguna aktif.';
  end if;

  return new;
end;
$$;

create or replace function public.can_create_meeting_at(p_node uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    public.is_session_valid()
    and public.my_role() in ('direktur_unit', 'manager', 'kepala_divisi')
    and p_node in (select public.my_role_scope(array['direktur_unit', 'manager', 'kepala_divisi']))
    and exists (select 1 from public.org_nodes n where n.id = p_node and n.is_active),
    false
  );
$$;

commit;

-- =====================================================================
-- ROLLBACK (manual): jalankan ulang definisi meetings_guard dari 20261116000000 (dengan larangan grup) dan can_create_meeting_at dari 20270106000000 (n.kind <> 'grup').
--   Rapat tingkat grup yang sudah dibuat tetap ada; pulihkan dengan memindahkan atau membatalkannya lebih dulu.
-- =====================================================================
