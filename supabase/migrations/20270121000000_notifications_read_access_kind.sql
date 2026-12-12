-- =====================================================================
-- Perbaikan: notifikasi berjenis akses (permintaan akses sementara, penyerahan draf, peringatan koordinasi rapat, persetujuan tindakan administrasi, wakil penyetuju)
-- tidak punya rapat atau tindak lanjut terkait (entity_type = 'akses'), sehingga notifications_set_read tidak pernah dapat menandainya dibaca: syarat
-- can_view_meeting(meeting_id) selalu salah untuk meeting_id kosong. Kebijakan baca (notifications_select_own) sudah mengecualikan 'akses'; di sini penandaan dibaca
-- disamakan: notifikasi akses milik penerima boleh ditandai dibaca atau belum dibaca. Ditemukan lewat uji langsung di browser (2026-12-12).
-- =====================================================================

begin;

create or replace function public.notifications_set_read(p_keys text[], p_read boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_key   text;
  v_kind  text;
  v_id    uuid;
  v_n     integer;
  v_total integer := 0;
begin
  if v_uid is null or not public.is_session_valid() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if p_read is null or p_keys is null or coalesce(array_length(p_keys, 1), 0) > 500 then
    raise exception 'Data tidak valid.' using errcode = '22023';
  end if;

  foreach v_key in array p_keys loop
    v_n := 0;

    if v_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      update public.notifications n
         set read_at = case when p_read then now() end
       where n.id = v_key::uuid and n.recipient_id = v_uid and (n.read_at is null) = p_read
         and case when n.entity_type = 'akses' then true when n.action_id is not null then public.can_view_action(n.action_id) else public.can_view_meeting(n.meeting_id) end;
      get diagnostics v_n = row_count;
    elsif v_key ~ '^(pengingat|notulen-review|notulen-revisi|deadline|terlambat|verifikasi):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      v_kind := split_part(v_key, ':', 1);
      v_id := split_part(v_key, ':', 2)::uuid;

      if p_read then
        if (v_kind in ('pengingat', 'notulen-review', 'notulen-revisi') and public.can_view_meeting(v_id))
           or (v_kind in ('deadline', 'terlambat', 'verifikasi') and public.can_view_action(v_id)) then
          insert into public.notification_reads (user_id, key) values (v_uid, v_key) on conflict (user_id, key) do nothing;
          get diagnostics v_n = row_count;
        end if;
      else
        delete from public.notification_reads r where r.user_id = v_uid and r.key = v_key;
        get diagnostics v_n = row_count;
      end if;
    end if;

    v_total := v_total + v_n;
  end loop;

  return v_total;
end;
$$;

commit;

-- =====================================================================
-- ROLLBACK (manual): jalankan ulang definisi notifications_set_read dari 20261202000000_action_items.sql.
-- =====================================================================
