-- =====================================================================
-- Tahap I (keputusan pemilik 2026-12-12): SEMUA tindakan Super Admin wajib persetujuan pihak berwenang, termasuk organisasi. M62 sudah menggerbang semua perubahan
-- HAK AKSES; migrasi ini menutup sisanya:
--  * Struktur organisasi: tambah, ubah nama/kode, aktifkan/nonaktifkan node (tulis langsung ke org_nodes, kini lewat pemicu yang menuntut persetujuan).
--    Penyetuju menurut kewenangan: perubahan di dalam satu unit disetujui Direktur/Mudir unit itu; menambah, mengubah, atau menonaktifkan UNIT menyentuh grup, jadi CEO atau wakilnya.
--  * Master jabatan: tambah, ubah, hapus jabatan (tingkat grup: CEO atau wakilnya).
--  * Pengaturan sistem (batas sesi, batas tinjauan notulen, hari idle, batas lampiran, aturan penyelesaian, template notulen) dan jenis rapat: CEO atau wakilnya.
--  * Tim/komite (simpan, anggota): CEO atau wakilnya. Nama/NOID akun: penyetuju akun itu (Direktur/Mudir unitnya); akun yang baru dibuat (undangan, <= 5 menit) dilengkapi tanpa persetujuan.
--  * Kebijakan tulis langsung pada app_settings dan meeting_types dicabut: perubahan hanya lewat fungsi yang digerbang.
-- Tidak digerbang (disengaja): keputusan akses sementara (sudah alur permintaan sendiri), pembuatan undangan akun (tanpa hak sampai penugasan, yang digerbang).
-- =====================================================================

begin;

alter table public.admin_approvals drop constraint admin_approvals_action_check;
alter table public.admin_approvals add constraint admin_approvals_action_check check (action in (
  'cabut_super_admin', 'nonaktifkan_akun', 'aktifkan_akun', 'hapus_akun', 'ubah_cakupan_admin', 'tunjuk_admin', 'ubah_penugasan', 'ubah_role_akun',
  'ubah_jabatan_node', 'selaraskan_role', 'ubah_kedalaman_admin', 'atur_auditor', 'akses_rapat_admin', 'penanggung_jawab_rapat',
  'mutasi_butuh', 'mutasi_lepas', 'mutasi_eksekusi_induk', 'mutasi_eksekusi_tujuan',
  'tambah_node', 'ubah_node', 'aktif_node', 'tambah_jabatan_master', 'ubah_jabatan_master', 'hapus_jabatan_master', 'ubah_pengaturan', 'simpan_jenis_rapat', 'simpan_tim', 'anggota_tim', 'ubah_profil_akun'));

create or replace function public.action_label(p_action text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_action
           when 'cabut_super_admin' then 'mencabut Super Admin'
           when 'nonaktifkan_akun' then 'menonaktifkan akun'
           when 'aktifkan_akun' then 'mengaktifkan akun'
           when 'hapus_akun' then 'menghapus akun'
           when 'ubah_cakupan_admin' then 'mengubah cakupan Super Admin'
           when 'tunjuk_admin' then 'menunjuk Super Admin'
           when 'ubah_penugasan' then 'mengubah penugasan'
           when 'ubah_role_akun' then 'mengubah role akun'
           when 'ubah_jabatan_node' then 'mengubah jabatan di sebuah unit'
           when 'selaraskan_role' then 'menyelaraskan role akun dengan jabatan'
           when 'ubah_kedalaman_admin' then 'mengubah kedalaman Super Admin unit'
           when 'atur_auditor' then 'mengatur penugasan Auditor'
           when 'akses_rapat_admin' then 'memberi izin akses rapat'
           when 'penanggung_jawab_rapat' then 'menetapkan penanggung jawab rapat'
           when 'mutasi_butuh' then 'mengajukan kebutuhan personel antar unit'
           when 'mutasi_lepas' then 'melepas personel ke unit lain'
           when 'mutasi_eksekusi_induk' then 'melaksanakan perpindahan personel (pihak induk)'
           when 'mutasi_eksekusi_tujuan' then 'melaksanakan perpindahan personel (pihak unit tujuan)'
           when 'tambah_node' then 'menambah node organisasi'
           when 'ubah_node' then 'mengubah nama atau kode node organisasi'
           when 'aktif_node' then 'mengaktifkan atau menonaktifkan node organisasi'
           when 'tambah_jabatan_master' then 'menambah jabatan pada master jabatan'
           when 'ubah_jabatan_master' then 'mengubah jabatan pada master jabatan'
           when 'hapus_jabatan_master' then 'menghapus jabatan dari master jabatan'
           when 'ubah_pengaturan' then 'mengubah pengaturan sistem'
           when 'simpan_jenis_rapat' then 'menyimpan jenis rapat'
           when 'simpan_tim' then 'menyimpan tim atau komite'
           when 'anggota_tim' then 'mengubah anggota tim atau komite'
           when 'ubah_profil_akun' then 'mengubah nama atau NOID akun'
         end;
$$;

create or replace function public.approval_descriptor(p_action text, p_args jsonb)
returns table (target_user uuid, args jsonb, scope_nodes uuid[], ceo_only boolean, summary text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user   uuid := nullif(p_args ->> 'user', '')::uuid;
  v_node   uuid := nullif(p_args ->> 'node', '')::uuid;
  v_items  jsonb;
  v_scope  uuid[] := '{}';
  v_name   text;
  v_is_sa  boolean := false;
  v_ceo    boolean := false;
  v_args   jsonb := p_args;
  v_sum    text;
begin
  if v_user is not null then
    select pr.full_name, (pr.role = 'super_admin') into v_name, v_is_sa from public.profiles pr where pr.id = v_user;
  end if;

  v_sum := initcap(public.action_label(p_action)) || coalesce(' ' || v_name, '');

  case p_action
    when 'ubah_penugasan' then
      select coalesce(jsonb_agg(jsonb_build_object('n', x.org_node_id, 'p', x.position_id) order by x.org_node_id, x.position_id), '[]'::jsonb)
        into v_items from jsonb_to_recordset(coalesce(p_args -> 'items', '[]'::jsonb)) as x(org_node_id uuid, position_id uuid);
      v_args := jsonb_build_object('user', v_user, 'items', v_items);
      v_scope := array(select n from (select ua.org_node_id n from public.user_assignments ua where ua.user_id = v_user
                                      union select y.n from jsonb_to_recordset(v_items) as y(n uuid, p uuid)) s);
      v_sum := 'Ubah penugasan ' || coalesce(v_name, '?') || ': ' || coalesce((
        select string_agg(coalesce(nd.name, '?') || ' — ' || coalesce(po.name, '?'), '; ' order by nd.name)
          from jsonb_to_recordset(v_items) as y(n uuid, p uuid)
          left join public.org_nodes nd on nd.id = y.n left join public.positions po on po.id = y.p), '(tanpa penugasan)');
    when 'aktifkan_akun', 'nonaktifkan_akun', 'hapus_akun' then
      v_args := jsonb_build_object('user', v_user);
      v_scope := array(select ua.org_node_id from public.user_assignments ua where ua.user_id = v_user);
    when 'ubah_role_akun' then
      v_args := jsonb_build_object('user', v_user, 'role', p_args ->> 'role');
      v_scope := array(select ua.org_node_id from public.user_assignments ua where ua.user_id = v_user);
      v_sum := v_sum || ' menjadi ' || coalesce(public.role_label((p_args ->> 'role')::public.app_role), '?');
      v_ceo := (p_args ->> 'role') = 'super_admin';
    when 'ubah_jabatan_node' then
      v_args := jsonb_build_object('node', v_node, 'position', nullif(p_args ->> 'position', '')::uuid, 'role', p_args ->> 'role');
      v_scope := array[v_node];
      v_sum := coalesce((select 'Jabatan ' || po.name || ' di ' || nd.name || case when p_args ->> 'role' is null then ': dihapus' else ': hak akses ' || public.role_label((p_args ->> 'role')::public.app_role) end
                           from public.org_nodes nd, public.positions po where nd.id = v_node and po.id = nullif(p_args ->> 'position', '')::uuid), v_sum);
    when 'selaraskan_role' then
      v_args := '{}'::jsonb; v_ceo := true;
      v_sum := 'Selaraskan role semua akun dengan jabatannya';
    when 'tunjuk_admin', 'ubah_cakupan_admin' then
      v_args := jsonb_build_object('user', v_user, 'node', v_node); v_ceo := true;
      v_sum := v_sum || ' untuk ' || coalesce((select nd.name from public.org_nodes nd where nd.id = v_node), '?');
    when 'cabut_super_admin' then
      v_args := jsonb_build_object('user', v_user); v_ceo := true;
    when 'ubah_kedalaman_admin' then
      v_args := jsonb_build_object('node', v_node, 'depth', p_args ->> 'depth'); v_ceo := true;
      v_sum := 'Kedalaman Super Admin ' || coalesce((select nd.name from public.org_nodes nd where nd.id = v_node), '?') || ' menjadi ' || coalesce(p_args ->> 'depth', '?');
    when 'atur_auditor' then
      v_args := jsonb_build_object('user', v_user, 'on', coalesce((p_args ->> 'on')::boolean, false)); v_ceo := true;
      v_sum := case when (p_args ->> 'on')::boolean then 'Beri' else 'Cabut' end || ' penugasan Auditor ' || coalesce(v_name, '?');
    when 'akses_rapat_admin' then
      v_args := jsonb_build_object('meeting', nullif(p_args ->> 'meeting', '')::uuid, 'user', v_user, 'can_edit', coalesce((p_args ->> 'can_edit')::boolean, false)); v_ceo := true;
      v_sum := 'Beri izin ' || case when (p_args ->> 'can_edit')::boolean then 'edit' else 'baca' end || ' rapat kepada ' || coalesce(v_name, '?') || ' (koordinasi Super Admin)';
    when 'penanggung_jawab_rapat' then
      v_args := jsonb_build_object('meeting', nullif(p_args ->> 'meeting', '')::uuid, 'user', v_user); v_ceo := true;
      v_sum := 'Tetapkan ' || coalesce(v_name, '?') || ' sebagai penanggung jawab utama rapat (koordinasi Super Admin)';
    when 'mutasi_butuh' then
      v_args := jsonb_build_object('dest', nullif(p_args ->> 'dest', '')::uuid, 'position', nullif(p_args ->> 'position', '')::uuid);
      v_scope := array[(v_args ->> 'dest')::uuid];
      v_sum := 'Kebutuhan personel: ' || coalesce((select po.name from public.positions po where po.id = (v_args ->> 'position')::uuid), '?') || ' untuk '
               || coalesce((select nd.name from public.org_nodes nd where nd.id = (v_args ->> 'dest')::uuid), '?');
    when 'mutasi_lepas', 'mutasi_eksekusi_induk', 'mutasi_eksekusi_tujuan' then
      v_args := jsonb_build_object('transfer', nullif(p_args ->> 'transfer', '')::uuid);
      select case when p_action = 'mutasi_lepas' then t.source_node when p_action = 'mutasi_eksekusi_tujuan' then t.dest_node end,
             coalesce((select pr.full_name from public.profiles pr where pr.id = t.user_id), '?') || ' dari '
               || coalesce((select nd.name from public.org_nodes nd where nd.id = t.source_node), '?') || ' ke ' || coalesce((select nd.name from public.org_nodes nd where nd.id = t.dest_node), '?')
        into v_node, v_name
        from public.staff_transfers t where t.id = (v_args ->> 'transfer')::uuid;
      v_scope := case when v_node is null then '{}' else array[v_node] end;
      v_ceo := p_action = 'mutasi_eksekusi_induk';
      v_sum := case p_action when 'mutasi_lepas' then 'Lepas ' when 'mutasi_eksekusi_induk' then 'Laksanakan perpindahan (induk) ' else 'Laksanakan perpindahan (tujuan) ' end || coalesce(v_name, '?');
    when 'tambah_node' then
      v_args := jsonb_build_object('parent', nullif(p_args ->> 'parent', '')::uuid, 'name', btrim(coalesce(p_args ->> 'name', '')), 'code', nullif(btrim(coalesce(p_args ->> 'code', '')), ''));
      v_scope := array[(v_args ->> 'parent')::uuid];
      v_sum := 'Tambah node organisasi "' || (v_args ->> 'name') || '" di ' || coalesce((select nd.name from public.org_nodes nd where nd.id = (v_args ->> 'parent')::uuid), '?');
    when 'ubah_node' then
      v_args := jsonb_build_object('node', v_node, 'name', btrim(coalesce(p_args ->> 'name', '')), 'code', nullif(btrim(coalesce(p_args ->> 'code', '')), ''));
      v_scope := array(select x from unnest(array[v_node, (select nd.parent_id from public.org_nodes nd where nd.id = v_node and nd.kind = 'unit')]) x where x is not null);
      v_sum := 'Ubah node organisasi ' || coalesce((select nd.name from public.org_nodes nd where nd.id = v_node), '?') || ' menjadi "' || (v_args ->> 'name') || '"';
    when 'aktif_node' then
      v_args := jsonb_build_object('node', v_node, 'active', coalesce((p_args ->> 'active')::boolean, false));
      v_scope := array(select x from unnest(array[v_node, (select nd.parent_id from public.org_nodes nd where nd.id = v_node and nd.kind = 'unit')]) x where x is not null);
      v_sum := case when (v_args ->> 'active')::boolean then 'Aktifkan' else 'Nonaktifkan' end || ' node organisasi ' || coalesce((select nd.name from public.org_nodes nd where nd.id = v_node), '?') || ' (dan seluruh turunannya bila dinonaktifkan)';
    when 'tambah_jabatan_master' then
      v_args := jsonb_build_object('name', btrim(coalesce(p_args ->> 'name', '')));
      v_sum := 'Tambah jabatan "' || (v_args ->> 'name') || '" pada master jabatan';
    when 'ubah_jabatan_master' then
      v_args := jsonb_build_object('position', nullif(p_args ->> 'position', '')::uuid, 'name', btrim(coalesce(p_args ->> 'name', '')), 'active', coalesce((p_args ->> 'active')::boolean, true));
      v_sum := 'Ubah jabatan ' || coalesce((select po.name from public.positions po where po.id = (v_args ->> 'position')::uuid), '?') || ' pada master jabatan menjadi "' || (v_args ->> 'name') || '"';
    when 'hapus_jabatan_master' then
      v_args := jsonb_build_object('position', nullif(p_args ->> 'position', '')::uuid);
      v_sum := 'Hapus jabatan ' || coalesce((select po.name from public.positions po where po.id = (v_args ->> 'position')::uuid), '?') || ' dari master jabatan';
    when 'ubah_pengaturan' then
      v_args := jsonb_build_object('setting', coalesce(p_args ->> 'setting', ''), 'value', p_args -> 'value');
      v_sum := 'Ubah pengaturan sistem: ' || case v_args ->> 'setting'
        when 'session_max_hours' then 'batas umur sesi'
        when 'minute_review_sla_days' then 'batas tinjauan notulen'
        when 'primary_idle_days' then 'batas penanggung jawab tidak aktif'
        when 'attachment_limits' then 'batas lampiran'
        when 'aturan_selesai' then 'aturan penyelesaian tindak lanjut unit'
        when 'template_notulen' then 'template notulen jenis rapat'
        else coalesce(v_args ->> 'setting', '?') end || ' menjadi ' || left(coalesce((v_args -> 'value')::text, '?'), 120);
    when 'simpan_jenis_rapat' then
      v_args := jsonb_build_object('id', nullif(p_args ->> 'id', '')::uuid, 'code', nullif(p_args ->> 'code', ''), 'name', btrim(coalesce(p_args ->> 'name', '')),
                                   'active', (p_args ->> 'active')::boolean, 'sort', (p_args ->> 'sort')::integer);
      v_sum := case when (v_args ->> 'id') is null then 'Tambah' else 'Ubah' end || ' jenis rapat "' || (v_args ->> 'name') || '"';
    when 'simpan_tim' then
      v_args := jsonb_build_object('team', nullif(p_args ->> 'team', '')::uuid, 'name', btrim(coalesce(p_args ->> 'name', '')),
                                   'description', nullif(btrim(coalesce(p_args ->> 'description', '')), ''), 'active', (p_args ->> 'active')::boolean);
      v_sum := case when (v_args ->> 'team') is null then 'Buat' else 'Ubah' end || ' tim/komite "' || (v_args ->> 'name') || '"';
    when 'anggota_tim' then
      v_args := jsonb_build_object('team', nullif(p_args ->> 'team', '')::uuid,
                                   'users', coalesce((select jsonb_agg(x order by x) from jsonb_array_elements_text(coalesce(p_args -> 'users', '[]'::jsonb)) x), '[]'::jsonb));
      v_sum := 'Ubah anggota tim ' || coalesce((select t.name from public.teams t where t.id = (v_args ->> 'team')::uuid), '?') || ' (' || jsonb_array_length(v_args -> 'users') || ' anggota)';
    when 'ubah_profil_akun' then
      v_args := jsonb_build_object('user', v_user, 'name', btrim(coalesce(p_args ->> 'name', '')), 'employee_no', nullif(btrim(coalesce(p_args ->> 'employee_no', '')), ''));
      v_scope := array(select ua.org_node_id from public.user_assignments ua where ua.user_id = v_user);
      v_sum := 'Ubah nama/NOID akun ' || coalesce(v_name, '?') || ' menjadi "' || (v_args ->> 'name') || '"';
    else
      raise exception 'Jenis tindakan tidak dikenal.' using errcode = '22023';
  end case;

  -- Terhadap Super Admin, tanpa node terdampak, atau yang menyentuh tingkat grup: hanya CEO atau wakilnya.
  v_ceo := v_ceo or v_is_sa or cardinality(v_scope) = 0
           or exists (select 1 from public.org_nodes nd where nd.id = any (v_scope) and nd.kind = 'grup');

  return query select v_user, v_args, v_scope, v_ceo, v_sum;
end;
$$;

create or replace function public.admin_set_session_max_hours(p_hours integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old integer := public.session_max_hours();
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if p_hours is null or p_hours not between 1 and 72 then
    raise exception 'Batas sesi harus 1-72 jam.' using errcode = '22023';
  end if;

  perform public.require_admin_approval('ubah_pengaturan', jsonb_build_object('setting', 'session_max_hours', 'value', to_jsonb(p_hours)));
  update public.app_settings set value = to_jsonb(p_hours), updated_at = now(), updated_by = (select auth.uid()) where key = 'session_max_hours';
  perform public.write_audit('Ubah', 'Pengaturan', 'Batas umur sesi', 'Batas umur sesi masuk diubah.',
    jsonb_build_array(jsonb_build_object('field', 'Jam', 'before', v_old::text, 'after', p_hours::text)));
end;
$$;

create or replace function public.admin_set_review_sla(p_days integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old text;
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if p_days is null or p_days not between 1 and 30 then
    raise exception 'Batas tinjauan harus 1-30 hari.' using errcode = '22023';
  end if;

  perform public.require_admin_approval('ubah_pengaturan', jsonb_build_object('setting', 'minute_review_sla_days', 'value', to_jsonb(p_days)));
  select value::text into v_old from public.app_settings where key = 'minute_review_sla_days';
  update public.app_settings set value = to_jsonb(p_days) where key = 'minute_review_sla_days';
  perform public.write_audit('Ubah', 'Pengaturan', 'Batas tinjauan notulen', 'Batas hari tinjauan notulen diubah.',
    jsonb_build_array(jsonb_build_object('field', 'Hari', 'before', v_old, 'after', p_days::text)));
end;
$$;

create or replace function public.admin_set_completion_rule(p_unit uuid, p_rule text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  select n.name into v_name from public.org_nodes n where n.id = p_unit and n.kind = 'unit';
  if v_name is null then
    raise exception 'Unit tidak ditemukan.' using errcode = 'P0002';
  end if;
  if p_rule is null or p_rule not in ('note_or_evidence', 'evidence_required') then
    raise exception 'Aturan tidak dikenal.' using errcode = '22023';
  end if;

  perform public.require_admin_approval('ubah_pengaturan', jsonb_build_object('setting', 'aturan_selesai', 'value', jsonb_build_object('unit', p_unit, 'rule', p_rule)));
  insert into public.unit_completion_rules (org_node_id, rule) values (p_unit, p_rule)
  on conflict (org_node_id) do update set rule = excluded.rule;
  perform set_config('yp.audit_entity', p_unit::text, true);
  perform public.write_audit('Ubah', 'Pengaturan', 'Aturan selesai ' || v_name, 'Aturan penyelesaian tindak lanjut unit diubah.',
    jsonb_build_array(jsonb_build_object('field', 'Aturan', 'before', null, 'after', p_rule)));
end;
$$;

create or replace function public.admin_set_primary_idle_days(p_days integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if p_days is null or p_days not between 1 and 90 then
    raise exception 'Batas harus 1 sampai 90 hari.' using errcode = '22023';
  end if;

  perform public.require_admin_approval('ubah_pengaturan', jsonb_build_object('setting', 'primary_idle_days', 'value', to_jsonb(p_days)));
  insert into public.app_settings (key, value) values ('primary_idle_days', to_jsonb(p_days))
  on conflict (key) do update set value = excluded.value;

  perform public.write_audit('Ubah', 'Pengaturan', 'Batas penanggung jawab tidak aktif', 'Batas diubah menjadi ' || p_days || ' hari.');
end;
$$;

create or replace function public.admin_set_attachment_limits(p_max_mb integer, p_types text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if p_max_mb is null or p_max_mb not between 1 and 50 then
    raise exception 'Ukuran maksimum harus 1 sampai 50 MB.' using errcode = '22023';
  end if;
  if p_types is null or cardinality(p_types) not between 1 and 30 or exists (select 1 from unnest(p_types) t where t !~ '^[a-z0-9]{1,8}$')
     or exists (select 1 from unnest(p_types) t where t in ('exe','bat','cmd','com','msi','js','vbs','ps1','sh','jar','dll','scr','html','htm','svg')) then
    raise exception 'Daftar jenis berkas tidak valid atau memuat jenis berbahaya.' using errcode = '22023';
  end if;

  perform public.require_admin_approval('ubah_pengaturan', jsonb_build_object('setting', 'attachment_limits', 'value', jsonb_build_object('max_mb', p_max_mb, 'types', (select to_jsonb(array_agg(t order by t)) from unnest(p_types) t))));
  update public.app_settings set value = to_jsonb(p_max_mb) where key = 'attachment_max_mb';
  update public.app_settings set value = to_jsonb(p_types) where key = 'attachment_allowed_types';
  perform public.write_audit('Ubah', 'Pengaturan', 'Batas lampiran', 'Batas ukuran dan jenis lampiran diubah.',
    jsonb_build_array(jsonb_build_object('field', 'Ukuran maks (MB)', 'after', p_max_mb::text)));
end;
$$;

create or replace function public.admin_set_minute_template(p_type uuid, p_template jsonb)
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

  perform public.require_admin_approval('ubah_pengaturan', jsonb_build_object('setting', 'template_notulen', 'value', jsonb_build_object('type', p_type, 'template', p_template)));
  update public.meeting_types set minute_template = p_template where id = p_type returning name into v_name;

  if v_name is null then
    raise exception 'Jenis rapat tidak ditemukan.' using errcode = 'P0002';
  end if;

  perform public.write_audit('Ubah', 'Jenis rapat', v_name, 'Template notulen jenis rapat diubah.');
end;
$$;

create or replace function public.admin_save_meeting_type(p_id uuid, p_code text, p_name text, p_active boolean, p_sort integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id   uuid := p_id;
  v_name text := btrim(coalesce(p_name, ''));
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if char_length(v_name) not between 2 and 60 then
    raise exception 'Nama jenis rapat harus 2-60 karakter.' using errcode = '22023';
  end if;

  perform public.require_admin_approval('simpan_jenis_rapat', jsonb_build_object('id', p_id, 'code', p_code, 'name', v_name, 'active', p_active, 'sort', p_sort));
  if v_id is null then
    if coalesce(p_code, '') !~ '^[a-z0-9_]{2,30}$' then
      raise exception 'Kode harus 2-30 huruf kecil, angka, atau garis bawah.' using errcode = '22023';
    end if;
    insert into public.meeting_types (code, name, is_active, sort_order)
    values (p_code, v_name, coalesce(p_active, true), coalesce(p_sort, 0)) returning id into v_id;
  else
    update public.meeting_types set name = v_name, is_active = coalesce(p_active, is_active), sort_order = coalesce(p_sort, sort_order) where id = v_id;
    if not found then
      raise exception 'Jenis rapat tidak ditemukan.' using errcode = 'P0002';
    end if;
    if not exists (select 1 from public.meeting_types t where t.is_active) then
      raise exception 'Minimal satu jenis rapat harus aktif.' using errcode = '22023';
    end if;
  end if;

  perform set_config('yp.audit_entity', v_id::text, true);
  perform public.write_audit(case when p_id is null then 'Buat' else 'Ubah' end, 'Jenis Rapat', v_name,
    case when p_id is null then 'Jenis rapat ditambahkan.' else 'Jenis rapat diubah.' end,
    jsonb_build_array(jsonb_build_object('field', 'Aktif', 'before', null, 'after', coalesce(p_active, true)::text)));

  return v_id;
end;
$$;

create or replace function public.admin_save_team(p_id uuid, p_name text, p_description text, p_active boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id   uuid;
  v_old  public.teams;
  v_name text := btrim(coalesce(p_name, ''));
  v_desc text := nullif(btrim(coalesce(p_description, '')), '');
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if char_length(v_name) not between 3 and 100 then
    raise exception 'Nama tim 3–100 karakter.' using errcode = '22023';
  end if;
  if v_desc is not null and char_length(v_desc) > 300 then
    raise exception 'Deskripsi maksimal 300 karakter.' using errcode = '22023';
  end if;
  if exists (select 1 from public.teams t where lower(btrim(t.name)) = lower(v_name) and t.id is distinct from p_id) then
    raise exception 'Nama tim sudah dipakai.' using errcode = '22023';
  end if;

  perform public.require_admin_approval('simpan_tim', jsonb_build_object('team', p_id, 'name', v_name, 'description', v_desc, 'active', p_active));
  if p_id is null then
    insert into public.teams (name, description, is_active, created_by)
    values (v_name, v_desc, coalesce(p_active, true), (select auth.uid()))
    returning id into v_id;

    perform set_config('yp.audit_entity', v_id::text, true);
    perform public.write_audit('Buat', 'Tim', v_name, 'Tim/komite dibuat.');
  else
    select * into v_old from public.teams where id = p_id for update;

    if not found then
      raise exception 'Tim tidak ditemukan.' using errcode = 'P0002';
    end if;

    update public.teams
       set name = v_name, description = v_desc, is_active = coalesce(p_active, v_old.is_active), updated_at = now()
     where id = p_id
    returning id into v_id;

    perform set_config('yp.audit_entity', v_id::text, true);
    perform public.write_audit(
      case when v_old.is_active and not coalesce(p_active, v_old.is_active) then 'Nonaktifkan'
           when not v_old.is_active and coalesce(p_active, v_old.is_active) then 'Aktifkan' else 'Ubah' end,
      'Tim', v_name,
      'Tim/komite diperbarui' || case when v_old.name <> v_name then ' (nama sebelumnya: ' || v_old.name || ')' else '' end || '.');
  end if;

  return v_id;
end;
$$;

create or replace function public.admin_set_team_members(p_team uuid, p_users uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name  text;
  v_users uuid[] := coalesce(array(select distinct u from unnest(coalesce(p_users, '{}'::uuid[])) u where u is not null), '{}');
  v_added integer;
  v_removed integer;
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select t.name into v_name from public.teams t where t.id = p_team for update;

  if v_name is null then
    raise exception 'Tim tidak ditemukan.' using errcode = 'P0002';
  end if;
  if cardinality(v_users) > 200 then
    raise exception 'Anggota tim maksimal 200 orang.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_users) u
              where not exists (select 1 from public.profiles p where p.id = u and p.is_active and p.role <> 'super_admin')) then
    raise exception 'Anggota tim harus pengguna aktif dan bukan Super Admin.' using errcode = '22023';
  end if;

  perform public.require_admin_approval('anggota_tim', jsonb_build_object('team', p_team, 'users', to_jsonb(array(select u from unnest(v_users) u order by u))));
  delete from public.team_members m where m.team_id = p_team and not (m.user_id = any (v_users));
  get diagnostics v_removed = row_count;

  insert into public.team_members (team_id, user_id) select p_team, u from unnest(v_users) u on conflict do nothing;
  get diagnostics v_added = row_count;

  if v_added + v_removed > 0 then
    perform set_config('yp.audit_entity', p_team::text, true);
    perform public.write_audit('Ubah', 'Tim', v_name, 'Anggota tim diperbarui: ' || v_added || ' ditambahkan, ' || v_removed || ' dikeluarkan.');
  end if;

  return cardinality(v_users);
end;
$$;

create or replace function public.admin_update_user(p_user uuid, p_full_name text, p_employee_no text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name     text := btrim(coalesce(p_full_name, ''));
  v_no       text := nullif(btrim(coalesce(p_employee_no, '')), '');
  v_old_name text;
  v_old_no   text;
  v_changes  jsonb := '[]'::jsonb;
begin
  if not public.can_admin_user(p_user) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  if char_length(v_name) not between 2 and 120 then
    raise exception 'Nama lengkap harus 2–120 karakter.';
  end if;

  if v_no is not null and char_length(v_no) > 30 then
    raise exception 'NOID maksimal 30 karakter.';
  end if;

  if not exists (select 1 from public.profiles p where p.id = p_user) then
    raise exception 'Pengguna tidak ditemukan.';
  end if;

  v_old_name := (select p.full_name from public.profiles p where p.id = p_user);
  v_old_no   := (select p.employee_no from public.profiles p where p.id = p_user);

  -- Mengubah nama atau NOID akun yang sudah berjalan perlu persetujuan; akun yang baru dibuat (undangan) dilengkapi sebagai bagian pembuatannya.
  if (v_old_name is distinct from v_name or v_old_no is distinct from v_no)
     and (select p.created_at from public.profiles p where p.id = p_user) < now() - interval '5 minutes' then
    perform public.require_admin_approval('ubah_profil_akun', jsonb_build_object('user', p_user, 'name', v_name, 'employee_no', v_no));
  end if;

  update public.profiles set full_name = v_name, employee_no = v_no where id = p_user;

  if v_old_name is distinct from v_name then
    v_changes := v_changes || jsonb_build_array(jsonb_build_object('field', 'Nama', 'before', v_old_name, 'after', v_name));
  end if;

  if v_old_no is distinct from v_no then
    v_changes := v_changes || jsonb_build_array(jsonb_build_object('field', 'NOID', 'before', v_old_no, 'after', v_no));
  end if;

  if jsonb_array_length(v_changes) > 0 then
    perform public.write_audit('Ubah', 'Pengguna', v_name, 'Profil pengguna diubah.', v_changes);
  end if;
end;
$$;

-- Penulisan LANGSUNG ke tabel (dari aplikasi, sebagai pengguna terautentikasi) wajib persetujuan. Pemicu ini berjalan sebagai pemanggil (bukan definer), sehingga
-- penulisan di dalam fungsi definer lain (yang sudah menggerbang sendiri) dan penurunan berantai (kedalaman pemicu > 1) tidak ikut digerbang.
create function public.approval_gate_direct(p_action text, p_args jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if pg_trigger_depth() < 1 then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  perform public.require_admin_approval(p_action, p_args);
end;
$$;

revoke all on function public.approval_gate_direct(text, jsonb) from public, anon;
grant execute on function public.approval_gate_direct(text, jsonb) to authenticated;

create function public.org_nodes_approval()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user <> 'authenticated' or pg_trigger_depth() > 1 or not public.is_any_super_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    perform public.approval_gate_direct('tambah_node', jsonb_build_object('parent', new.parent_id, 'name', new.name, 'code', new.code));
  else
    if new.is_active is distinct from old.is_active then
      perform public.approval_gate_direct('aktif_node', jsonb_build_object('node', new.id, 'active', new.is_active));
    end if;
    if new.name is distinct from old.name or new.code is distinct from old.code then
      perform public.approval_gate_direct('ubah_node', jsonb_build_object('node', new.id, 'name', new.name, 'code', new.code));
    end if;
  end if;

  return new;
end;
$$;

create trigger org_nodes_approval
  before insert or update on public.org_nodes
  for each row execute function public.org_nodes_approval();

create function public.positions_approval()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user <> 'authenticated' or pg_trigger_depth() > 1 or not public.is_any_super_admin() then
    return coalesce(new, old);
  end if;

  if tg_op = 'INSERT' then
    perform public.approval_gate_direct('tambah_jabatan_master', jsonb_build_object('name', new.name));
  elsif tg_op = 'DELETE' then
    perform public.approval_gate_direct('hapus_jabatan_master', jsonb_build_object('position', old.id));

    return old;
  elsif new.name is distinct from old.name or new.is_active is distinct from old.is_active then
    perform public.approval_gate_direct('ubah_jabatan_master', jsonb_build_object('position', new.id, 'name', new.name, 'active', new.is_active));
  end if;

  return new;
end;
$$;

create trigger positions_approval
  before insert or update or delete on public.positions
  for each row execute function public.positions_approval();

-- Pengaturan dan jenis rapat hanya berubah lewat fungsi yang digerbang (bukan tulis langsung).
drop policy "settings_update_admin" on public.app_settings;
drop policy "meeting_types_insert_admin" on public.meeting_types;
drop policy "meeting_types_update_admin" on public.meeting_types;

commit;

-- =====================================================================
-- ROLLBACK (manual): begin; drop trigger org_nodes_approval on public.org_nodes; drop trigger positions_approval on public.positions;
--   drop function public.org_nodes_approval(), public.positions_approval(), public.approval_gate_direct(text, jsonb);
--   pulihkan kebijakan settings_update_admin, meeting_types_insert_admin, meeting_types_update_admin (is_super_admin());
--   jalankan ulang definisi fungsi dari migrasi aslinya (tanpa baris require_admin_approval) serta action_label, approval_descriptor, dan batasan admin_approvals_action_check dari 20270112000000; commit;
-- =====================================================================
