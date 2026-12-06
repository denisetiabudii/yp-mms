-- =====================================================================
-- YP-MMS — template notulen per jenis rapat (FR-019) dan entitas inti PRD §12 yang belum bernama
-- Prasyarat: notulen, tindak lanjut, organisasi (sampai 20261217000000).
--
--   * meeting_types.minute_template: kerangka isi dan petunjuk per kolom notulen untuk rapat rutin, koordinasi, evaluasi, keputusan,
--     dan khusus. Template memberi kerangka awal (outline) pada pembahasan tiap agenda saat notulen pertama dibuat dan petunjuk
--     isian; tidak menambah syarat wajib. Super Admin dapat mengubahnya (diaudit).
--   * Pandangan (security_invoker, jadi RLS tabel dasar tetap berlaku bagi pemanggil) bagi entitas PRD §12:
--     organizations, units, departments, divisions (dari org_nodes), meeting_decisions (dari isi notulen),
--     approvals (dari riwayat notulen), action_assignees (PIC + pendukung). Tidak ada data ganda.
--   * Tabel rujukan roles, permissions, role_permissions: kamus kewenangan tingkat peran. HANYA-BACA: penegakan tetap di fungsi
--     basis data dan kode (kewenangan per rapat seperti pimpinan, notulis, PIC bukan peran). Super Admin tetap administratif murni.
-- =====================================================================

begin;

alter table public.meeting_types add column minute_template jsonb not null default '{}'::jsonb
  check (jsonb_typeof(minute_template) = 'object');

update public.meeting_types set minute_template = jsonb_build_object(
  'hint', 'Rapat rutin: catat perkembangan sejak rapat sebelumnya, poin yang dibahas, dan hal yang perlu ditindaklanjuti.',
  'outline', jsonb_build_object('discussion', E'Perkembangan sejak rapat sebelumnya:\n\nPoin yang dibahas:\n'),
  'placeholders', jsonb_build_object('keyPoints', 'Poin penting yang disepakati', 'issues', 'Isu yang belum selesai dari rapat sebelumnya'))
 where code = 'rutin';
update public.meeting_types set minute_template = jsonb_build_object(
  'hint', 'Rapat koordinasi: catat pihak yang terlibat, kebutuhan koordinasi, dan pembagian peran.',
  'outline', jsonb_build_object('discussion', E'Pihak atau divisi yang terlibat:\n\nKebutuhan koordinasi:\n\nPembagian peran dan tanggung jawab:\n'),
  'placeholders', jsonb_build_object('inputs', 'Masukan tiap pihak', 'recommendations', 'Kesepakatan koordinasi dan tindak lanjut'))
 where code = 'koordinasi';
update public.meeting_types set minute_template = jsonb_build_object(
  'hint', 'Rapat evaluasi: bandingkan target dan capaian, analisis penyebab, dan catat perbaikan yang disepakati.',
  'outline', jsonb_build_object('discussion', E'Target atau rencana:\n\nCapaian:\n\nAnalisis penyebab:\n\nPerbaikan yang disepakati:\n'),
  'placeholders', jsonb_build_object('facts', 'Data capaian dan angka pendukung', 'obstacles', 'Kendala yang menghambat capaian'))
 where code = 'evaluasi';
update public.meeting_types set minute_template = jsonb_build_object(
  'hint', 'Rapat pengambilan keputusan: catat pokok masalah, opsi, dasar pertimbangan, lalu rumuskan keputusan beserta tindak lanjutnya.',
  'outline', jsonb_build_object('discussion', E'Pokok permasalahan:\n\nOpsi yang dipertimbangkan:\n\nDasar dan pertimbangan:\n\nKeputusan yang diambil:\n'),
  'placeholders', jsonb_build_object('conclusion', 'Keputusan akhir yang disepakati peserta', 'recommendations', 'Tindak lanjut yang diperlukan (PIC dan tenggat dibuat di Tindak Lanjut)'))
 where code = 'keputusan';
update public.meeting_types set minute_template = jsonb_build_object(
  'hint', 'Rapat khusus: catat latar belakang, agenda khusus, dan pihak terkait.',
  'outline', jsonb_build_object('discussion', E'Latar belakang rapat khusus:\n\nHal khusus yang dibahas:\n\nPihak terkait:\n'),
  'placeholders', jsonb_build_object('issues', 'Isu khusus dan risiko'))
 where code = 'khusus';

create function public.admin_set_minute_template(p_type uuid, p_template jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
  k text;
  v text;
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if p_template is null or jsonb_typeof(p_template) <> 'object' or exists (select 1 from jsonb_object_keys(p_template) key where key not in ('hint', 'outline', 'placeholders')) then
    raise exception 'Template tidak valid.' using errcode = '22023';
  end if;
  if p_template ? 'hint' and (jsonb_typeof(p_template -> 'hint') <> 'string' or char_length(p_template ->> 'hint') > 400) then
    raise exception 'Petunjuk maksimal 400 karakter.' using errcode = '22023';
  end if;

  foreach k in array array['outline', 'placeholders'] loop
    if p_template ? k then
      if jsonb_typeof(p_template -> k) <> 'object' then
        raise exception 'Template tidak valid.' using errcode = '22023';
      end if;
      for v in select key from jsonb_object_keys(p_template -> k) key loop
        if v not in ('discussion', 'keyPoints', 'facts', 'inputs', 'issues', 'conclusion', 'obstacles', 'recommendations')
           or jsonb_typeof(p_template -> k -> v) <> 'string' or char_length(p_template -> k ->> v) > 600 then
          raise exception 'Kolom template tidak valid atau terlalu panjang.' using errcode = '22023';
        end if;
      end loop;
    end if;
  end loop;

  update public.meeting_types set minute_template = p_template where id = p_type returning name into v_name;

  if v_name is null then
    raise exception 'Jenis rapat tidak ditemukan.' using errcode = 'P0002';
  end if;

  perform public.write_audit('Ubah', 'Jenis rapat', v_name, 'Template notulen jenis rapat diubah.');
end;
$$;

revoke all on function public.admin_set_minute_template(uuid, jsonb) from public, anon;
grant execute on function public.admin_set_minute_template(uuid, jsonb) to authenticated;

-- Entitas organisasi PRD §12 (tampilan di atas org_nodes).
create view public.organizations with (security_invoker = true) as
  select n.id, n.name, n.code, n.is_active from public.org_nodes n where n.kind = 'grup';
create view public.units with (security_invoker = true) as
  select n.id, n.parent_id as organization_id, n.name, n.code, n.is_active from public.org_nodes n where n.kind = 'unit';
create view public.departments with (security_invoker = true) as
  select n.id, n.parent_id as unit_id, n.name, n.code, n.is_active from public.org_nodes n where n.kind = 'departemen';
create view public.divisions with (security_invoker = true) as
  select n.id, n.parent_id as department_id, n.name, n.code, n.is_active from public.org_nodes n where n.kind = 'divisi';

-- Keputusan rapat (dari isi notulen) dengan jumlah tindak lanjutnya.
create view public.meeting_decisions with (security_invoker = true) as
  select mm.meeting_id, d.ord::integer as position, d.value ->> 'id' as decision_id, d.value ->> 'text' as text,
         d.value ->> 'basis' as basis, d.value ->> 'category' as category,
         coalesce((d.value ->> 'needsAction')::boolean, true) as needs_action,
         nullif(d.value ->> 'ownerId', '')::uuid as owner_id, mm.status as minute_status,
         (select count(*) from public.action_items a where a.meeting_id = mm.meeting_id and a.decision_id = d.value ->> 'id') as action_count,
         (select count(*) from public.action_items a where a.meeting_id = mm.meeting_id and a.decision_id = d.value ->> 'id'
             and a.status not in ('selesai', 'dibatalkan')) as open_action_count
    from public.meeting_minutes mm
    cross join lateral jsonb_array_elements(case when jsonb_typeof(mm.content -> 'decisions') = 'array' then mm.content -> 'decisions' else '[]'::jsonb end)
         with ordinality as d(value, ord);

-- Peninjauan dan persetujuan notulen (dari riwayat notulen).
create view public.approvals with (security_invoker = true) as
  select e.id, e.meeting_id, e.at, e.actor_id, e.action, e.note
    from public.minute_events e
   where e.action in ('Diajukan untuk tinjauan', 'Disetujui', 'Revisi diminta', 'Ditolak', 'Amandemen dimulai');

-- PIC dan pendukung tindak lanjut.
create view public.action_assignees with (security_invoker = true) as
  select a.id as action_id, a.pic_id as user_id, 'pic'::text as assignee_role from public.action_items a
  union all
  select s.action_id, s.user_id, 'pendukung'::text from public.action_supporters s;

revoke all on public.organizations, public.units, public.departments, public.divisions, public.meeting_decisions, public.approvals, public.action_assignees from public, anon, authenticated;
grant select on public.organizations, public.units, public.departments, public.divisions, public.meeting_decisions, public.approvals, public.action_assignees to authenticated;

-- Kamus kewenangan tingkat peran (hanya-baca).
create table public.roles (
  code             text primary key,
  name             text not null,
  description      text not null,
  administrative_only boolean not null default false
);
create table public.permissions (
  code        text primary key,
  area        text not null,
  description text not null
);
create table public.role_permissions (
  role_code       text not null references public.roles (code) on delete cascade,
  permission_code text not null references public.permissions (code) on delete cascade,
  primary key (role_code, permission_code)
);

insert into public.roles (code, name, description, administrative_only) values
  ('super_admin', 'Super Admin Grup', 'Konfigurasi sistem, master data, pengguna, role, dan audit. Tidak berperan dalam alur rapat dan tidak membuka isi rapat.', true),
  ('ceo', 'CEO Grup', 'Dasbor dan laporan lintas unit; rapat sesuai kewenangan atau undangan; rapat Rahasia tidak terbuka otomatis.', false),
  ('direktur_unit', 'Direktur/Mudir Unit', 'Mengelola rapat dalam unit, meninjau laporan unit, menyetujui notulen sesuai alur.', false),
  ('manager', 'Manager', 'Mengelola rapat dan tindak lanjut pada departemen/unit yang menjadi tanggung jawabnya.', false),
  ('kepala_divisi', 'Kepala Divisi/Koordinator', 'Mengelola rapat divisi, memantau tindak lanjut divisi, meninjau progres tim.', false),
  ('notulis', 'Notulis', 'Membuat dan memperbarui draf notulen rapat yang ditugaskan dan mengirimkannya untuk ditinjau.', false),
  ('staff', 'Staff/Karyawan', 'Melihat rapat yang diundang, mengisi kehadiran, melihat dan memperbarui tugas yang ditugaskan.', false),
  ('pimpinan_rapat', 'Pimpinan Rapat', 'Memimpin rapat, memvalidasi hasil, meminta revisi, dan menyetujui notulen sesuai kewenangan.', false);

insert into public.permissions (code, area, description) values
  ('workflow.access', 'Alur kerja', 'Membuka halaman alur kerja rapat (Super Admin dikecualikan).'),
  ('meeting.view_scope', 'Rapat', 'Melihat rapat sesuai unit, undangan, dan klasifikasi.'),
  ('meeting.create', 'Rapat', 'Membuat rapat pada cakupan unit/departemen.'),
  ('meeting.manage_scope', 'Rapat', 'Mengelola rapat pada cakupannya (jadwal, peserta, akses).'),
  ('minute.draft', 'Notulen', 'Menyusun draf notulen (kewenangan per rapat: notulis yang ditugaskan).'),
  ('minute.review', 'Notulen', 'Meninjau, meminta revisi, atau menyetujui notulen (kewenangan per rapat: pimpinan rapat).'),
  ('action.update_own', 'Tindak lanjut', 'Memperbarui progres tugas yang ditugaskan.'),
  ('report.view', 'Laporan', 'Melihat laporan sesuai cakupan.'),
  ('dashboard.view', 'Dasbor', 'Melihat dasbor sesuai cakupan.'),
  ('admin.users', 'Administrasi', 'Mengelola pengguna, role, dan penugasan.'),
  ('admin.organization', 'Administrasi', 'Mengelola struktur organisasi, jabatan, jenis rapat, dan pengaturan.'),
  ('admin.audit', 'Administrasi', 'Membaca dan mengekspor audit log.'),
  ('admin.access_requests', 'Administrasi', 'Memutuskan permintaan akses sementara.');

insert into public.role_permissions (role_code, permission_code)
select r.code, p.code from public.roles r cross join public.permissions p
 where (r.code <> 'super_admin' and p.code in ('workflow.access', 'meeting.view_scope', 'dashboard.view', 'action.update_own'))
    or (r.code in ('direktur_unit', 'manager', 'kepala_divisi') and p.code in ('meeting.create', 'meeting.manage_scope', 'minute.review'))
    or (r.code in ('ceo', 'direktur_unit', 'manager', 'kepala_divisi') and p.code = 'report.view')
    or (r.code = 'notulis' and p.code = 'minute.draft')
    or (r.code = 'pimpinan_rapat' and p.code = 'minute.review')
    or (r.code = 'super_admin' and p.code like 'admin.%');

alter table public.roles enable row level security;
alter table public.permissions enable row level security;
alter table public.role_permissions enable row level security;
create policy "roles_select" on public.roles for select to authenticated using (true);
create policy "permissions_select" on public.permissions for select to authenticated using (true);
create policy "role_permissions_select" on public.role_permissions for select to authenticated using (true);
revoke all on public.roles, public.permissions, public.role_permissions from anon, authenticated;
grant select on public.roles, public.permissions, public.role_permissions to authenticated;

commit;

-- =====================================================================
-- ROLLBACK MANUAL: drop view public.action_assignees, approvals, meeting_decisions, divisions, departments, units, organizations;
--   drop table public.role_permissions, permissions, roles; drop function public.admin_set_minute_template(uuid, jsonb);
--   alter table public.meeting_types drop column minute_template.
-- =====================================================================
