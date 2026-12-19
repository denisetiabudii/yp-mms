-- =====================================================================
-- YP-MMS — dua aturan yang selama ini hanya dijaga tampilan, kini juga dijaga database
-- Prasyarat: 20270225000000 (pemeriksaan notulis), 20261210000000 (validasi isi notulen).
--
-- 1. Penanggung jawab keputusan (PRD 8.1) yang BARU ditetapkan pada notulen:
--      a. harus peserta rapat itu (orang lain diundang sebagai peserta dahulu), dan
--      b. bukan orang yang sedang menyimpan notulen (penulis tidak menunjuk dirinya sendiri).
--    Hanya penetapan baru yang diperiksa: pemilik lama yang sudah tercatat tidak menghalangi penyimpanan notulen lama.
--    Dipasang sebagai pemicu pada meeting_minutes sehingga draf, pengajuan, dan amandemen sama-sama terjaga.
-- 2. CEO tidak dapat menjadi notulis lewat jalur buat/ubah rapat (meeting_create, meeting_save). Aturan ini sudah berlaku di
--    meeting_set_notetaker; Super Admin sudah ditolak oleh pemicu people_guard.
-- Tidak ada perubahan pada data yang sudah ada.
-- =====================================================================

begin;

create function public.minute_decision_owner_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_old jsonb;
  v_item jsonb;
  v_owner text;
begin
  if jsonb_typeof(new.content -> 'decisions') is distinct from 'array' then
    return new;
  end if;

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
      raise exception 'Penanggung jawab keputusan tidak boleh diri sendiri. Pilih peserta rapat yang lain.' using errcode = '22023';
    end if;

    if not exists (select 1 from public.meeting_participants mp where mp.meeting_id = new.meeting_id and mp.user_id::text = v_owner) then
      raise exception 'Penanggung jawab keputusan harus peserta rapat ini. Undang orangnya sebagai peserta lebih dahulu.' using errcode = '22023';
    end if;
  end loop;

  return new;
end;
$$;

revoke all on function public.minute_decision_owner_guard() from public, anon, authenticated;

create trigger meeting_minutes_decision_owner_guard
  before insert or update of content on public.meeting_minutes
  for each row execute function public.minute_decision_owner_guard();

create function public.meeting_notetaker_role_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.notetaker_id is not null
     and (tg_op = 'INSERT' or new.notetaker_id is distinct from old.notetaker_id)
     and exists (select 1 from public.profiles p where p.id = new.notetaker_id and p.role = 'ceo') then
    raise exception 'CEO dan Super Admin tidak dapat menjadi notulis.' using errcode = '22023';
  end if;

  return new;
end;
$$;

revoke all on function public.meeting_notetaker_role_guard() from public, anon, authenticated;

create trigger meetings_notetaker_role_guard
  before insert or update of notetaker_id on public.meetings
  for each row execute function public.meeting_notetaker_role_guard();

commit;

-- =====================================================================
-- ROLLBACK (manual):
--   drop trigger meeting_minutes_decision_owner_guard on public.meeting_minutes;
--   drop function public.minute_decision_owner_guard();
--   drop trigger meetings_notetaker_role_guard on public.meetings;
--   drop function public.meeting_notetaker_role_guard();
-- =====================================================================
