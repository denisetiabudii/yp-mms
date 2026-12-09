-- =====================================================================
-- YP-MMS — saluran notifikasi e-mail dan WhatsApp (PRD §16, FR-014; keputusan pemilik 2026-12-09)
-- Prasyarat: notifikasi (20261124000000), notifikasi terjadwal (20261219000000), tindak lanjut (20261202000000).
--
-- Notifikasi dalam aplikasi tetap saluran utama. Tambahan ini memungkinkan pengiriman salinan ke e-mail dan/atau WhatsApp:
--   * notification_channels: pilihan MILIK PENGGUNA SENDIRI — e-mail aktif/nonaktif (bawaan aktif), nomor WhatsApp, dan waktu
--     persetujuan menerima WhatsApp. Nomor hanya dipakai bila pengguna menyetujui. Hanya pemiliknya yang dapat membaca barisnya;
--     tidak ada tulis langsung (lewat set_my_notification_channels). Nomor tidak pernah ditulis ke Audit Log.
--   * notifications.dispatched_at: penanda "sudah diserahkan ke pengirim". Pengirim (server aplikasi dengan kunci rahasia)
--     mengklaim notifikasi baru lewat notification_outbox_claim(): atomik dan aman bila dijalankan bersamaan (skip locked),
--     sehingga satu notifikasi tidak pernah dikirim dua kali. Notifikasi yang sudah ada saat migrasi ditandai terkirim
--     (tidak ada kiriman massal ke belakang); yang lebih tua dari 1 hari tidak dikirim lagi.
--   * Rapat Rahasia: klaim mengembalikan confidential = true; aplikasi mengirim teks netral tanpa judul.
-- =====================================================================

begin;

create table public.notification_channels (
  user_id             uuid primary key references public.profiles (id) on delete cascade,
  email_enabled       boolean not null default true,
  whatsapp_number     text check (whatsapp_number is null or whatsapp_number ~ '^62[0-9]{8,13}$'),
  whatsapp_consent_at timestamptz,
  updated_at          timestamptz not null default now(),
  constraint notification_channels_consent_needs_number check (whatsapp_consent_at is null or whatsapp_number is not null)
);

alter table public.notification_channels enable row level security;

create policy "notification_channels_select_own" on public.notification_channels
  for select to authenticated using (user_id = (select auth.uid()) and (select public.is_session_valid()));

revoke all on public.notification_channels from anon, authenticated;
grant select on public.notification_channels to authenticated;

-- Pengguna mengatur salurannya sendiri. Nomor dinormalisasi ke format internasional Indonesia (62…).
create function public.set_my_notification_channels(p_email boolean, p_whatsapp text, p_consent boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_digits text := regexp_replace(coalesce(p_whatsapp, ''), '[^0-9]', '', 'g');
  v_name   text;
begin
  if v_uid is null or not public.is_session_valid() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  if v_digits like '0%' then
    v_digits := '62' || substr(v_digits, 2);
  elsif v_digits like '8%' then
    v_digits := '62' || v_digits;
  end if;

  if v_digits <> '' and v_digits !~ '^62[0-9]{8,13}$' then
    raise exception 'Nomor WhatsApp tidak valid. Contoh: 0812xxxxxxx atau +62812xxxxxxx.' using errcode = '22023';
  end if;
  if coalesce(p_consent, false) and v_digits = '' then
    raise exception 'Isi nomor WhatsApp untuk menerima pemberitahuan lewat WhatsApp.' using errcode = '22023';
  end if;

  insert into public.notification_channels (user_id, email_enabled, whatsapp_number, whatsapp_consent_at, updated_at)
  values (v_uid, coalesce(p_email, true), nullif(v_digits, ''), case when coalesce(p_consent, false) then now() end, now())
  on conflict (user_id) do update
     set email_enabled = excluded.email_enabled,
         whatsapp_number = excluded.whatsapp_number,
         whatsapp_consent_at = case when coalesce(p_consent, false)
                                    then coalesce(public.notification_channels.whatsapp_consent_at, now()) end,
         updated_at = now();

  select p.full_name into v_name from public.profiles p where p.id = v_uid;
  perform set_config('yp.audit_entity', v_uid::text, true);
  perform public.write_audit('Ubah', 'Pengguna', coalesce(v_name, 'Pengguna'),
    'Saluran notifikasi diperbarui (e-mail ' || case when coalesce(p_email, true) then 'aktif' else 'nonaktif' end
    || ', WhatsApp ' || case when coalesce(p_consent, false) then 'aktif' else 'nonaktif' end || ').');
end;
$$;

revoke all on function public.set_my_notification_channels(boolean, text, boolean) from public, anon;
grant execute on function public.set_my_notification_channels(boolean, text, boolean) to authenticated;

-- Penanda pengiriman. Notifikasi lama dianggap sudah diserahkan (tidak ada kiriman massal ke belakang).
alter table public.notifications add column dispatched_at timestamptz;
update public.notifications set dispatched_at = now() where dispatched_at is null;
create index notifications_outbox on public.notifications (created_at) where dispatched_at is null;

-- Klaim notifikasi baru untuk dikirim lewat e-mail/WhatsApp. Hanya service_role (server aplikasi).
create function public.notification_outbox_claim(p_limit integer default 50)
returns table (id uuid, kind text, message text, meeting_id uuid, action_id uuid, confidential boolean,
               email text, email_enabled boolean, whatsapp_number text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Notifikasi yang terlewat lebih dari 1 hari tidak dikirim lagi (sudah usang).
  update public.notifications n set dispatched_at = now()
   where n.dispatched_at is null and n.created_at <= now() - interval '1 day';

  return query
  with picked as (
    select n.id
      from public.notifications n
     where n.dispatched_at is null
     order by n.created_at
     limit least(greatest(coalesce(p_limit, 50), 1), 200)
     for update of n skip locked
  ), claimed as (
    update public.notifications n set dispatched_at = now()
      from picked where n.id = picked.id
    returning n.id, n.kind, n.message, n.meeting_id, n.action_id, n.recipient_id
  )
  select c.id, c.kind, c.message, c.meeting_id, c.action_id,
         coalesce((select m.classification = 'rahasia' from public.meetings m where m.id = c.meeting_id), false)
           or (c.action_id is not null and public.action_is_confidential(c.action_id)),
         u.email::text,
         coalesce(ch.email_enabled, true),
         case when ch.whatsapp_consent_at is not null then ch.whatsapp_number end
    from claimed c
    join public.profiles p on p.id = c.recipient_id and p.is_active
    left join auth.users u on u.id = c.recipient_id
    left join public.notification_channels ch on ch.user_id = c.recipient_id;
end;
$$;

revoke all on function public.notification_outbox_claim(integer) from public, anon, authenticated;
grant execute on function public.notification_outbox_claim(integer) to service_role;

commit;

-- =====================================================================
-- ROLLBACK MANUAL: drop function public.notification_outbox_claim(integer), public.set_my_notification_channels(boolean, text, boolean);
--   drop index public.notifications_outbox; alter table public.notifications drop column dispatched_at;
--   drop table public.notification_channels.
-- =====================================================================
