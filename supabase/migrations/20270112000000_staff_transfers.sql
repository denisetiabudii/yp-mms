-- =====================================================================
-- Tahap H: perpindahan personel antar unit lewat permintaan berjenjang (rancangan 3.10, keputusan pemilik 2026-12-11).
-- Contoh: Unit B kekurangan Manager dan Unit A kelebihan. Super Admin Unit B mengajukan kebutuhan (disetujui pihak berwenang unit B); Super Admin Grup
-- mencari calon dan meminta unit sumber; Super Admin Unit A memutuskan (menyetujui dengan persetujuan pihak berwenang unit A); lalu Super Admin Grup
-- melaksanakannya dengan persetujuan pihak induk (CEO atau wakil) DAN pihak unit B. Tidak ada yang memindahkan orang sepihak: empat persetujuan
-- memakai mekanisme persetujuan yang sama (kata sandi penyetuju sendiri, 30 menit, sekali pakai). Seluruh rantai tercatat di audit log.
-- =====================================================================

begin;

alter table public.admin_approvals drop constraint admin_approvals_action_check;
alter table public.admin_approvals add constraint admin_approvals_action_check check (action in (
  'cabut_super_admin', 'nonaktifkan_akun', 'aktifkan_akun', 'hapus_akun', 'ubah_cakupan_admin', 'tunjuk_admin', 'ubah_penugasan', 'ubah_role_akun',
  'ubah_jabatan_node', 'selaraskan_role', 'ubah_kedalaman_admin', 'atur_auditor', 'akses_rapat_admin', 'penanggung_jawab_rapat',
  'mutasi_butuh', 'mutasi_lepas', 'mutasi_eksekusi_induk', 'mutasi_eksekusi_tujuan'));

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
    else
      raise exception 'Jenis tindakan tidak dikenal.' using errcode = '22023';
  end case;

  -- Terhadap Super Admin, tanpa node terdampak, atau yang menyentuh tingkat grup: hanya CEO atau wakilnya.
  v_ceo := v_ceo or v_is_sa or cardinality(v_scope) = 0
           or exists (select 1 from public.org_nodes nd where nd.id = any (v_scope) and nd.kind = 'grup');

  return query select v_user, v_args, v_scope, v_ceo, v_sum;
end;
$$;

-- Perpindahan personel antar unit (Tahap H): kebutuhan -> pencarian -> permintaan ke unit sumber -> izin pelepasan -> eksekusi.
create table public.staff_transfers (
  id                uuid primary key default gen_random_uuid(),
  status            text not null default 'dicari' check (status in ('dicari', 'menunggu_sumber', 'disetujui_sumber', 'selesai', 'ditolak_sumber', 'dibatalkan')),
  dest_node         uuid not null references public.org_nodes (id) on delete restrict,
  position_id       uuid not null references public.positions (id) on delete restrict,
  need_note         text not null check (char_length(btrim(need_note)) between 5 and 300),
  requested_by      uuid references public.profiles (id) on delete set null,
  user_id           uuid references public.profiles (id) on delete set null,
  source_node       uuid references public.org_nodes (id) on delete restrict,
  nominate_note     text check (nominate_note is null or char_length(btrim(nominate_note)) between 5 and 300),
  nominated_by      uuid references public.profiles (id) on delete set null,
  source_note       text check (source_note is null or char_length(btrim(source_note)) between 5 and 300),
  source_decided_by uuid references public.profiles (id) on delete set null,
  source_decided_at timestamptz,
  executed_by       uuid references public.profiles (id) on delete set null,
  executed_at       timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index staff_transfers_status_idx on public.staff_transfers (status);

alter table public.staff_transfers enable row level security;
revoke all on public.staff_transfers from public, anon, authenticated;

create function public.group_admin_ids()
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array(select p.id from public.profiles p
                         where p.role = 'super_admin' and p.is_active and not exists (select 1 from public.admin_scopes s where s.user_id = p.id)), '{}');
$$;

revoke all on function public.group_admin_ids() from public, anon, authenticated;

-- Super Admin Unit aktif yang mengurus sebuah node (bila ada), selain itu kosong (diurus Super Admin Grup).
create function public.scoped_admins_of(p_node uuid)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  with recursive up as (
    select n.id, n.parent_id from public.org_nodes n where n.id = p_node
    union
    select n.id, n.parent_id from public.org_nodes n join up on n.id = up.parent_id
  )
  select coalesce(array(select s.user_id from public.admin_scopes s join up on up.id = s.org_node_id
                          join public.profiles pr on pr.id = s.user_id and pr.is_active and pr.role = 'super_admin'), '{}');
$$;

revoke all on function public.scoped_admins_of(uuid) from public, anon, authenticated;

-- Boleh bertindak atas nama sumber/tujuan: Super Admin Unit yang mengurus node itu, atau Super Admin Grup bila node itu tidak punya Super Admin aktif sendiri.
create function public.can_act_for_node(p_node uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_any_super_admin() and (
    (select auth.uid()) = any (public.scoped_admins_of(p_node))
    or (public.is_super_admin() and cardinality(public.scoped_admins_of(p_node)) = 0)
  );
$$;

revoke all on function public.can_act_for_node(uuid) from public, anon;
grant execute on function public.can_act_for_node(uuid) to authenticated;

-- 1. Kebutuhan personel (Super Admin Unit tujuan, atau Super Admin Grup bila unit tujuan tidak punya Super Admin sendiri).
create function public.transfer_open(p_dest uuid, p_position uuid, p_note text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id   uuid;
  v_note text := btrim(coalesce(p_note, ''));
  v_node public.org_nodes;
begin
  if not public.can_act_for_node(p_dest) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select * into v_node from public.org_nodes n where n.id = p_dest and n.kind = 'unit' and n.is_active;

  if v_node.id is null then
    raise exception 'Unit tujuan tidak ditemukan atau tidak aktif.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.node_positions np where np.org_node_id = p_dest and np.position_id = p_position) then
    raise exception 'Jabatan itu tidak tersedia di unit tujuan.' using errcode = '22023';
  end if;
  if char_length(v_note) not between 5 and 300 then
    raise exception 'Alasan kebutuhan harus 5-300 karakter.' using errcode = '22023';
  end if;

  perform public.require_admin_approval('mutasi_butuh', jsonb_build_object('dest', p_dest, 'position', p_position));

  insert into public.staff_transfers (dest_node, position_id, need_note, requested_by)
  values (p_dest, p_position, v_note, (select auth.uid()))
  returning id into v_id;

  perform public.notify_request(public.group_admin_ids(), 'Ada kebutuhan personel untuk ' || v_node.name || ' yang perlu dicarikan.');
  perform public.write_audit('Kebutuhan personel', 'Mutasi', v_node.name, 'Kebutuhan personel antar unit diajukan.',
    jsonb_build_array(jsonb_build_object('field', 'Alasan', 'before', null, 'after', v_note)));

  return v_id;
end;
$$;

revoke all on function public.transfer_open(uuid, uuid, text) from public, anon;
grant execute on function public.transfer_open(uuid, uuid, text) to authenticated;

-- 2. Menunjuk calon dari unit lain (Super Admin Grup).
create function public.transfer_nominate(p_transfer uuid, p_user uuid, p_source uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t    public.staff_transfers;
  v_note text := btrim(coalesce(p_note, ''));
  v_src  public.org_nodes;
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select * into v_t from public.staff_transfers t where t.id = p_transfer for update;

  if v_t.id is null or v_t.status <> 'dicari' then
    raise exception 'Kebutuhan tidak ditemukan atau sudah diproses.' using errcode = 'P0002';
  end if;

  select * into v_src from public.org_nodes n where n.id = p_source and n.kind = 'unit' and n.is_active;

  if v_src.id is null or v_src.id = v_t.dest_node then
    raise exception 'Unit sumber harus unit aktif selain unit tujuan.' using errcode = '22023';
  end if;
  if char_length(v_note) not between 5 and 300 then
    raise exception 'Catatan harus 5-300 karakter.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles pr where pr.id = p_user and pr.is_active and pr.role <> 'super_admin') then
    raise exception 'Calon harus akun aktif bukan Super Admin.' using errcode = '22023';
  end if;
  if not exists (
       with recursive d as (select n.id from public.org_nodes n where n.id = p_source union select n.id from public.org_nodes n join d on n.parent_id = d.id)
       select 1 from public.user_assignments ua where ua.user_id = p_user and ua.org_node_id in (select id from d)) then
    raise exception 'Calon tidak bertugas di unit sumber.' using errcode = '22023';
  end if;

  update public.staff_transfers
     set status = 'menunggu_sumber', user_id = p_user, source_node = p_source, nominate_note = v_note, nominated_by = (select auth.uid()), updated_at = now()
   where id = p_transfer;

  perform public.notify_request(
    case when cardinality(public.scoped_admins_of(p_source)) > 0 then public.scoped_admins_of(p_source) else public.group_admin_ids() end,
    'Ada permintaan melepas personel dari ' || v_src.name || ' ke unit lain yang menunggu keputusan Anda.');
  perform public.write_audit('Calon mutasi', 'Mutasi', v_src.name, 'Calon personel diajukan ke unit sumber.',
    jsonb_build_array(jsonb_build_object('field', 'Catatan', 'before', null, 'after', v_note)));
end;
$$;

revoke all on function public.transfer_nominate(uuid, uuid, uuid, text) from public, anon;
grant execute on function public.transfer_nominate(uuid, uuid, uuid, text) to authenticated;

-- 3. Keputusan unit sumber (Super Admin Unit sumber, atau Super Admin Grup bila sumber tidak punya Super Admin sendiri); menyetujui perlu persetujuan pihak berwenang sumber.
create function public.transfer_source_decide(p_transfer uuid, p_accept boolean, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t    public.staff_transfers;
  v_note text := btrim(coalesce(p_note, ''));
begin
  select * into v_t from public.staff_transfers t where t.id = p_transfer for update;

  if v_t.id is null or v_t.status <> 'menunggu_sumber' then
    raise exception 'Permintaan tidak ditemukan atau sudah diputuskan.' using errcode = 'P0002';
  end if;
  if not public.can_act_for_node(v_t.source_node) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;
  if char_length(v_note) not between 5 and 300 then
    raise exception 'Catatan keputusan harus 5-300 karakter.' using errcode = '22023';
  end if;

  if p_accept then
    perform public.require_admin_approval('mutasi_lepas', jsonb_build_object('transfer', p_transfer));
  end if;

  update public.staff_transfers
     set status = case when p_accept then 'disetujui_sumber' else 'ditolak_sumber' end, source_note = v_note,
         source_decided_by = (select auth.uid()), source_decided_at = now(), updated_at = now()
   where id = p_transfer;

  perform public.notify_request(
    array_remove(array[v_t.requested_by] || public.group_admin_ids(), null),
    case when p_accept then 'Unit sumber menyetujui pelepasan personel. Perpindahan siap dieksekusi.' else 'Unit sumber menolak pelepasan personel.' end);
  perform public.write_audit(case when p_accept then 'Setujui pelepasan' else 'Tolak pelepasan' end, 'Mutasi',
    (select n.name from public.org_nodes n where n.id = v_t.source_node), 'Keputusan unit sumber atas permintaan pelepasan personel.',
    jsonb_build_array(jsonb_build_object('field', 'Catatan', 'before', null, 'after', v_note)));
end;
$$;

revoke all on function public.transfer_source_decide(uuid, boolean, text) from public, anon;
grant execute on function public.transfer_source_decide(uuid, boolean, text) to authenticated;

-- 4. Eksekusi (Super Admin Grup) dengan persetujuan pihak induk (CEO atau wakil) DAN pihak unit tujuan.
create function public.transfer_execute(p_transfer uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t     public.staff_transfers;
  v_name  text;
  v_dest  text;
begin
  if not public.is_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select * into v_t from public.staff_transfers t where t.id = p_transfer for update;

  if v_t.id is null or v_t.status <> 'disetujui_sumber' then
    raise exception 'Perpindahan belum disetujui unit sumber atau sudah diproses.' using errcode = 'P0002';
  end if;

  select pr.full_name into v_name from public.profiles pr where pr.id = v_t.user_id and pr.is_active and pr.role <> 'super_admin';

  if v_name is null then
    raise exception 'Akun yang dipindahkan tidak aktif lagi.' using errcode = '22023';
  end if;
  if exists (select 1 from public.admin_responsibility_blockers(v_t.user_id)) then
    raise exception 'Akun ini penanggung jawab tunggal rapat Rahasia. Alihkan tanggung jawabnya lebih dulu.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.node_positions np where np.org_node_id = v_t.dest_node and np.position_id = v_t.position_id) then
    raise exception 'Jabatan itu tidak tersedia lagi di unit tujuan.' using errcode = '22023';
  end if;

  perform public.require_admin_approval('mutasi_eksekusi_induk', jsonb_build_object('transfer', p_transfer));
  perform public.require_admin_approval('mutasi_eksekusi_tujuan', jsonb_build_object('transfer', p_transfer));

  -- Penugasan di unit sumber (dan turunannya) berakhir; penugasan baru dibuat di unit tujuan.
  delete from public.user_assignments ua
   where ua.user_id = v_t.user_id and ua.org_node_id in (
     with recursive d as (select n.id from public.org_nodes n where n.id = v_t.source_node union select n.id from public.org_nodes n join d on n.parent_id = d.id) select id from d);

  insert into public.user_assignments (user_id, org_node_id, position_id)
  values (v_t.user_id, v_t.dest_node, v_t.position_id)
  on conflict (user_id, org_node_id, position_id) do nothing;

  update public.staff_transfers set status = 'selesai', executed_by = (select auth.uid()), executed_at = now(), updated_at = now() where id = p_transfer;

  -- Sesi akun berakhir dan akun diberi tahu, seperti perubahan penugasan lain.
  update public.profiles set updated_at = now() where id = v_t.user_id;
  perform public.account_notice_create(v_t.user_id, 'penugasan_diubah',
    'Anda dipindahtugaskan ke unit lain. Sesi Anda diakhiri; masuk kembali untuk melanjutkan.');

  v_dest := (select n.name from public.org_nodes n where n.id = v_t.dest_node);
  perform public.notify_request(array_remove(array[v_t.requested_by, v_t.nominated_by, v_t.source_decided_by], null), 'Perpindahan personel ke ' || v_dest || ' selesai dilaksanakan.');
  perform public.write_audit('Mutasi personel', 'Mutasi', v_name, 'Personel dipindahkan antar unit.',
    jsonb_build_array(jsonb_build_object('field', 'Unit', 'before', (select n.name from public.org_nodes n where n.id = v_t.source_node), 'after', v_dest)));
end;
$$;

revoke all on function public.transfer_execute(uuid) from public, anon;
grant execute on function public.transfer_execute(uuid) to authenticated;

-- Membatalkan: pemohon atau Super Admin Grup, selama belum selesai.
create function public.transfer_cancel(p_transfer uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t public.staff_transfers;
begin
  select * into v_t from public.staff_transfers t where t.id = p_transfer for update;

  if v_t.id is null or v_t.status not in ('dicari', 'menunggu_sumber', 'disetujui_sumber') then
    raise exception 'Perpindahan tidak ditemukan atau sudah selesai.' using errcode = 'P0002';
  end if;
  if not (public.is_super_admin() or (select auth.uid()) = v_t.requested_by) or not public.is_any_super_admin() then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  update public.staff_transfers set status = 'dibatalkan', updated_at = now() where id = p_transfer;
  perform public.write_audit('Batalkan mutasi', 'Mutasi', (select n.name from public.org_nodes n where n.id = v_t.dest_node), 'Permintaan perpindahan personel dibatalkan.');
end;
$$;

revoke all on function public.transfer_cancel(uuid) from public, anon;
grant execute on function public.transfer_cancel(uuid) to authenticated;

-- Daftar untuk Super Admin: Grup melihat semua; Unit melihat yang tujuan atau sumbernya dalam cakupannya. Beserta hak bertindak pemanggil.
create function public.transfer_list()
returns table (
  id uuid, status text, dest_node uuid, dest_name text, position_id uuid, position_name text, need_note text, requester_name text,
  user_id uuid, user_name text, source_node uuid, source_name text, nominate_note text, source_note text, source_decider_name text,
  created_at timestamptz, executed_at timestamptz,
  can_nominate boolean, can_decide_source boolean, can_execute boolean, can_cancel boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, t.status, t.dest_node, d.name, t.position_id, po.name, t.need_note, rq.full_name,
         t.user_id, u.full_name, t.source_node, s.name, t.nominate_note, t.source_note, sd.full_name,
         t.created_at, t.executed_at,
         public.is_super_admin() and t.status = 'dicari',
         t.status = 'menunggu_sumber' and public.can_act_for_node(t.source_node),
         public.is_super_admin() and t.status = 'disetujui_sumber',
         t.status in ('dicari', 'menunggu_sumber', 'disetujui_sumber') and (public.is_super_admin() or t.requested_by = (select auth.uid()))
    from public.staff_transfers t
    join public.org_nodes d on d.id = t.dest_node
    join public.positions po on po.id = t.position_id
    left join public.profiles rq on rq.id = t.requested_by
    left join public.profiles u on u.id = t.user_id
    left join public.org_nodes s on s.id = t.source_node
    left join public.profiles sd on sd.id = t.source_decided_by
   where public.is_any_super_admin()
     and (public.is_super_admin() or t.dest_node in (select public.my_admin_nodes()) or t.source_node in (select public.my_admin_nodes()))
   order by t.created_at desc
   limit 100;
$$;

revoke all on function public.transfer_list() from public, anon;
grant execute on function public.transfer_list() to authenticated;

-- Calon dari sebuah unit sumber (Super Admin Grup): akun aktif bukan Super Admin yang bertugas di unit itu atau turunannya.
create function public.transfer_candidates(p_source uuid)
returns table (id uuid, full_name text, position_label text)
language sql
stable
security definer
set search_path = ''
as $$
  with recursive d as (select n.id from public.org_nodes n where n.id = p_source union select n.id from public.org_nodes n join d on n.parent_id = d.id)
  select pr.id, pr.full_name, public.person_position_label(pr.id)
    from public.profiles pr
   where public.is_super_admin() and pr.is_active and pr.role <> 'super_admin'
     and exists (select 1 from public.user_assignments ua where ua.user_id = pr.id and ua.org_node_id in (select id from d))
   order by pr.full_name;
$$;

revoke all on function public.transfer_candidates(uuid) from public, anon;
grant execute on function public.transfer_candidates(uuid) to authenticated;

commit;

-- =====================================================================
-- ROLLBACK (manual): jalankan ulang action_label dan approval_descriptor dari 20270109000000_approvals_all_access_changes.sql, kembalikan batasan
--   admin_approvals_action_check tanpa tindakan mutasi, lalu begin; drop function public.transfer_candidates(uuid), public.transfer_list(),
--   public.transfer_cancel(uuid), public.transfer_execute(uuid), public.transfer_source_decide(uuid, boolean, text),
--   public.transfer_nominate(uuid, uuid, uuid, text), public.transfer_open(uuid, uuid, text), public.can_act_for_node(uuid),
--   public.scoped_admins_of(uuid), public.group_admin_ids(); drop table public.staff_transfers; commit;
-- =====================================================================
