-- =====================================================================
-- YP-MMS — penanggung jawab keputusan dibatasi pada lingkup unit rapat (bukan hanya peserta)
-- Prasyarat: 20270302000000 (penjaga pemilik keputusan), 20270223000000 (user_in_meeting_scope).
--
-- Keputusan pemilik: pemilik keputusan boleh orang di lingkup unit penyelenggara (unit itu, bagian di bawahnya, dan tingkat di atasnya sampai
-- grup; sama dengan lingkup peserta di formulir rapat), tidak harus peserta. Pengecualian: rapat RAHASIA tetap hanya peserta, karena orang di luar
-- yang terlibat tidak boleh tahu isi keputusannya.
--
-- 1. minute_decision_owner_guard (pemicu dari 20270302000000) dilonggarkan: pemilik BARU harus peserta, atau (rapat Umum/Internal) orang di lingkup
--    unit rapat; tetap tidak boleh penyimpannya sendiri. Pemilik yang sudah tercatat tidak diperiksa ulang.
-- 2. minute_owner_candidates(p_meeting): daftar orang yang boleh dipilih (nama, jabatan, apakah peserta) untuk layar notulen. Notulis bukan
--    pengelola rapat, sehingga tidak boleh memanggil assignable_people; fungsi ini hanya untuk yang boleh melihat rapatnya dan hanya memuat
--    orang dalam lingkup (rapat Rahasia: peserta saja). Hanya nama dan jabatan.
-- Tidak ada perubahan pada data yang sudah ada.
-- =====================================================================

begin;

create or replace function public.minute_decision_owner_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_old    jsonb;
  v_item   jsonb;
  v_owner  text;
  v_node   uuid;
  v_secret boolean;
begin
  if jsonb_typeof(new.content -> 'decisions') is distinct from 'array' then
    return new;
  end if;

  select m.org_node_id, m.classification = 'rahasia' into v_node, v_secret from public.meetings m where m.id = new.meeting_id;

  for v_item in select * from jsonb_array_elements(new.content -> 'decisions') loop
    v_owner := nullif(v_item ->> 'ownerId', '');

    if v_owner is null then
      continue;
    end if;

    -- Pemilik yang sudah tercatat pada keputusan yang sama (id keputusan sama) tidak diperiksa ulang.
    if tg_op = 'UPDATE' and jsonb_typeof(old.content -> 'decisions') = 'array' then
      select d into v_old
        from jsonb_array_elements(old.content -> 'decisions') d
       where d ->> 'id' is not distinct from v_item ->> 'id'
       limit 1;

      if v_old is not null and nullif(v_old ->> 'ownerId', '') is not distinct from v_owner then
        continue;
      end if;
    end if;

    if v_uid is not null and v_owner = v_uid::text then
      raise exception 'Penanggung jawab keputusan tidak boleh diri sendiri. Pilih orang lain.' using errcode = '22023';
    end if;

    if not exists (select 1 from public.meeting_participants mp where mp.meeting_id = new.meeting_id and mp.user_id::text = v_owner)
       and not (not coalesce(v_secret, true)
                and v_owner ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                and public.user_in_meeting_scope(v_owner::uuid, v_node)) then
      raise exception 'Penanggung jawab keputusan harus peserta rapat ini atau orang di lingkup unit rapat (rapat Rahasia: hanya peserta).' using errcode = '22023';
    end if;
  end loop;

  return new;
end;
$$;

revoke all on function public.minute_decision_owner_guard() from public, anon, authenticated;

create function public.minute_owner_candidates(p_meeting uuid)
returns table (id uuid, full_name text, position_label text, is_participant boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_m public.meetings;
begin
  if not (public.is_session_valid() and public.is_workflow_user() and public.can_view_meeting(p_meeting)) then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;

  select * into v_m from public.meetings where public.meetings.id = p_meeting and public.meetings.deleted_at is null;

  if not found then
    raise exception 'Rapat tidak ditemukan.' using errcode = 'P0002';
  end if;

  return query
    select p.id, p.full_name, public.person_position_label(p.id),
           exists (select 1 from public.meeting_participants mp where mp.meeting_id = p_meeting and mp.user_id = p.id)
      from public.profiles p
     where p.is_active and p.role <> 'super_admin'
       and (exists (select 1 from public.meeting_participants mp where mp.meeting_id = p_meeting and mp.user_id = p.id)
            or (v_m.classification <> 'rahasia' and public.user_in_meeting_scope(p.id, v_m.org_node_id)))
     order by p.full_name, p.id;
end;
$$;

revoke all on function public.minute_owner_candidates(uuid) from public, anon;
grant execute on function public.minute_owner_candidates(uuid) to authenticated;

commit;

-- =====================================================================
-- ROLLBACK (manual): jalankan ulang minute_decision_owner_guard dari 20270302000000; drop function public.minute_owner_candidates(uuid);
-- =====================================================================
