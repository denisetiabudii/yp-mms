-- =====================================================================
-- YP-MMS — 05-meetings / perbaikan kerahasiaan audit izin akses rapat
-- Prasyarat: 20261116000000_meeting_core_schema.sql (trigger meeting_access_audit) dan
--            20261117000000_meeting_mutations.sql (public.meeting_label).
-- STATUS: DISIAPKAN LOKAL, BELUM DITERAPKAN. Hanya menambah (forward-only): TIDAK mengubah isi migrasi 8, 9, atau 10.
--
-- Masalah: meeting_access_audit() (migrasi 8) menulis JUDUL ASLI rapat ke audit_logs.object_label untuk setiap
-- pemberian/pencabutan izin akses, termasuk rapat berklasifikasi Rahasia. Audit log dibaca Super Admin, sedangkan
-- Super Admin tidak otomatis boleh melihat isi rapat Rahasia (PRD 5.1; keputusan interim D1). Semua jalur tulis di
-- migrasi 9 sudah memakai public.meeting_label(); hanya trigger ini yang terlewat.
--
-- Perbaikan: label audit = public.meeting_label(klasifikasi, judul), yaitu "Rapat Rahasia" untuk rapat Rahasia dan
-- judul untuk Umum/Internal (perilaku lama tidak berubah). Bila rapat sudah tidak ada (mis. baris akses ikut terhapus
-- bersama rapatnya), klasifikasi tidak dapat diketahui, sehingga label NETRAL "Rapat" dipakai (bukan judul).
-- Metadata aman yang ditambahkan: klasifikasi rapat pada kolom changes (tanpa judul, agenda, atau isi lain).
--
-- Yang SENGAJA tidak diubah:
--   * Baris audit yang sudah ada: audit_logs bersifat hanya-tambah (immutable) dan fungsi ini hanya berlaku ke depan.
--     Pada basis data pratinjau saat dirancang: 0 baris "Akses Rapat" dan 0 rapat, sehingga tidak ada riwayat bocor.
--   * Hak eksekusi, RLS, trigger, dan tabel: fungsi hanya diganti isinya (CREATE OR REPLACE mempertahankan ACL);
--     hak ditegaskan ulang di bawah (tidak dapat dipanggil klien).
--   * Teks bebas yang diketik pengguna (alasan ubah/batal rapat pada migrasi 9) belum disaring; lihat docs/production.
-- =====================================================================

begin;

create or replace function public.meeting_access_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r        public.meeting_access := case when tg_op = 'DELETE' then old else new end;
  v_class  public.meeting_classification;
  v_title  text;
  v_label  text;
  v_user   text := coalesce((select p.full_name from public.profiles p where p.id = r.user_id), 'Pengguna');
begin
  select m.classification, m.title into v_class, v_title from public.meetings m where m.id = r.meeting_id;

  -- Rapat Rahasia: jangan menaruh judul pada audit log yang dibaca Super Admin (PRD 5.1).
  -- Rapat tidak ditemukan: klasifikasi tidak diketahui, jadi hanya label netral.
  v_label := case when found then public.meeting_label(v_class, v_title) else 'Rapat' end;

  perform public.write_audit(
    case when tg_op = 'DELETE' then 'Cabut akses rapat' else 'Beri akses rapat' end,
    'Akses Rapat',
    v_label,
    case when tg_op = 'DELETE'
         then 'Akses ' || v_user || ' ke rapat dicabut.'
         else 'Akses ke rapat diberikan kepada ' || v_user || '.' end,
    jsonb_build_array(
      jsonb_build_object('field', 'pengguna', 'before', null, 'after', v_user),
      jsonb_build_object('field', 'klasifikasi', 'before', null, 'after', coalesce(v_class::text, 'tidak diketahui'))
    )
  );

  return null;
end;
$$;

-- Fungsi trigger tidak untuk dipanggil klien (sama dengan migrasi 8; ditegaskan ulang).
revoke all on function public.meeting_access_audit() from public, anon, authenticated;

commit;

-- =====================================================================
-- ROLLBACK (manual; mengembalikan isi fungsi ke versi migrasi 8, yang membocorkan judul rapat Rahasia: pakai hanya bila
-- benar-benar perlu). Baris audit yang sudah tertulis tidak berubah oleh rollback maupun oleh migrasi ini.
--   begin;
--   create or replace function public.meeting_access_audit()
--   returns trigger language plpgsql security definer set search_path = '' as $f$
--   declare
--     r        public.meeting_access := case when tg_op = 'DELETE' then old else new end;
--     v_title  text := coalesce((select m.title from public.meetings m where m.id = r.meeting_id), 'Rapat');
--     v_user   text := coalesce((select p.full_name from public.profiles p where p.id = r.user_id), 'Pengguna');
--   begin
--     perform public.write_audit(
--       case when tg_op = 'DELETE' then 'Cabut akses rapat' else 'Beri akses rapat' end, 'Akses Rapat', v_title,
--       case when tg_op = 'DELETE' then 'Akses ' || v_user || ' ke rapat dicabut.' else 'Akses ke rapat diberikan kepada ' || v_user || '.' end,
--       jsonb_build_array(jsonb_build_object('field', 'pengguna', 'before', null, 'after', v_user)));
--     return null;
--   end; $f$;
--   revoke all on function public.meeting_access_audit() from public, anon, authenticated;
--   commit;
-- =====================================================================
