-- Merapikan struktur uji agar sesuai PRD (keputusan pemilik 2026-12-19): hanya unit dan departemen PRD, jenis rapat PRD, dan akun uji dengan nama
-- seperti orang sungguhan di unit-unit itu. Dijalankan SEKALI lewat jembatan persetujuan pada database DEV. Satu transaksi: gagal di mana pun = tidak ada yang berubah.
--
-- Yang dihapus:
--   * 24 node organisasi di luar PRD (semua "[UJI...]", "asli rongawi", "Ngawi" dan turunannya, "ROHNGAWI" dan turunannya, "sfjk", "scdr");
--   * 51 rapat di node-node itu beserta isinya (peserta, agenda, notulen, lampiran, tindak lanjut 12 butir, notifikasi, riwayat);
--   * 10 jenis rapat sampah (gbvnbh, hfdj, iuytdfg, iuytrsa, "ubah SLA tinjauan notulen", uiydtf, "Uji Jenis", uyedt, uyghj, yhfd);
--   * permintaan rapat dan pemindahan staf yang menunjuk node-node itu.
-- Yang dipertahankan: Yuk Peduli Grup; unit LAZ Yuk Peduli, Badan Wakaf Yuk Peduli, TKQ Madinatul Quran, RTQ Madinatul Quran, Kemasjidan; departemen LAZ
-- Fundraising, Program, Keuangan, CRM, Marketing; divisi ADS, CMS, CRM (di Fundraising); lima jenis rapat PRD; 7 rapat di Grup, Keuangan dan divisi CRM.
-- Akun yang sudah ada TIDAK dihapus: penugasannya dipindah ke node PRD. 18 akun baru (dibuat terpisah di Supabase Auth) diberi penugasan di sini.
do $do$
declare
  dry boolean := false;
  v_n int;
  v_msg text;
begin
  create temporary table t_keep (id uuid primary key) on commit drop;
  insert into t_keep values
    ('823c0f7f-dd4a-4dc7-81ff-8c549e93034c'), ('001f3984-5890-480a-ab05-70162693fcfb'), ('4a2bd7c1-d868-4928-b3a1-af69d6574aa1'),
    ('d91b555a-f604-48e5-80fb-78b9db9d815a'), ('50c99447-3997-4f74-b4b4-c971a0e17c1a'), ('ef279d64-4369-4c1b-ae22-4b54530f2641'),
    ('2c1fab91-4bb8-40f7-86c8-8144cd0fde1b'), ('1a3d3ed6-7a14-4cb9-9cd1-b223dab9759a'), ('7e7da817-b133-4765-a512-e3d74854fdb4'),
    ('2a97c174-356e-478e-99f1-daeab460cfb7'), ('05f76c20-70fa-46c7-b8ce-159e7c0d567e'), ('a1c0ceb1-6e5b-4c73-ab4c-ac1e469a402f'),
    ('b29b6f18-35b4-4636-8d33-0e98e9826de5'), ('47b724eb-35ef-4ab1-8a59-38dff268e46d');

  -- Pengaman: struktur yang dipertahankan harus persis seperti yang diperiksa.
  select count(*) into v_n from org_nodes where id in (select id from t_keep);
  if v_n <> 14 then raise exception 'node PRD tidak lengkap: %', v_n; end if;
  select count(*) into v_n from org_nodes where id not in (select id from t_keep);
  if v_n <> 24 then raise exception 'jumlah node yang dihapus % (seharusnya 24)', v_n; end if;
  if exists (select 1 from org_nodes k where k.id in (select id from t_keep) and k.parent_id is not null and k.parent_id not in (select id from t_keep)) then
    raise exception 'ada node PRD yang induknya akan dihapus';
  end if;
  if exists (select 1 from org_nodes where id in ('a1c0ceb1-6e5b-4c73-ab4c-ac1e469a402f','b29b6f18-35b4-4636-8d33-0e98e9826de5','47b724eb-35ef-4ab1-8a59-38dff268e46d') and parent_id <> '1a3d3ed6-7a14-4cb9-9cd1-b223dab9759a') then
    raise exception 'divisi ADS/CMS/CRM tidak berada di Fundraising LAZ';
  end if;
  select count(*) into v_n from meetings m where m.org_node_id not in (select id from t_keep);
  if v_n <> 51 then raise exception 'jumlah rapat yang dihapus % (seharusnya 51)', v_n; end if;
  if exists (select 1 from meetings where org_node_id not in (select id from t_keep) and locked_at is not null) then raise exception 'ada rapat terkunci yang akan dihapus'; end if;
  if (select count(*) from auth.users where email in ('hasan.basri@yp-mms.test', 'sari.wulandari@yp-mms.test', 'anisa.putri@yp-mms.test', 'fatimah.azzahra@yp-mms.test', 'ilham.ramadhan@yp-mms.test', 'yusuf.maulana@yp-mms.test', 'maryam.zahra@yp-mms.test', 'umar.faruq@yp-mms.test', 'fikri.hakim@yp-mms.test', 'nurul.hidayah@yp-mms.test', 'budi.santoso@yp-mms.test', 'tri.wahyuni@yp-mms.test', 'dewi.lestari@yp-mms.test', 'ahmad.fauzi@yp-mms.test', 'rizky.pratama@yp-mms.test', 'rahmat.hidayat@yp-mms.test', 'lina.marlina@yp-mms.test', 'eko.prasetyo@yp-mms.test')) <> 18 then raise exception 'akun baru belum dibuat semua'; end if;

  -- 1. Rujukan berstatus RESTRICT ke node dan rapat yang akan dihapus.
  delete from staff_transfers where source_node not in (select id from t_keep) or dest_node not in (select id from t_keep);
  delete from meeting_requests where org_node_id not in (select id from t_keep);
  delete from action_items where meeting_id in (select id from meetings where org_node_id not in (select id from t_keep));

  -- 2. Rapat di node non-PRD (isinya ikut terhapus lewat CASCADE).
  delete from meetings where org_node_id not in (select id from t_keep);

  -- 3. Admin unit: cakupannya dipindah ke unit PRD.
  update admin_scopes set org_node_id = '4a2bd7c1-d868-4928-b3a1-af69d6574aa1' where user_id = '20b01559-795a-4fd6-ad2f-5257be5ab5ae';
  update admin_scopes set org_node_id = 'd91b555a-f604-48e5-80fb-78b9db9d815a' where user_id = '6bb73ad5-d67f-474d-8685-adf89d5d57e4';
  update admin_scopes set org_node_id = '50c99447-3997-4f74-b4b4-c971a0e17c1a' where user_id = '197e2b9e-bd2a-4549-bb15-e721bb439176';

  -- 4. Akun yang sudah ada: penugasan dipindah ke node PRD.
  update user_assignments set org_node_id = '4a2bd7c1-d868-4928-b3a1-af69d6574aa1' where id = '6e311e8b-b6e8-4388-9b2b-81249091399c'; -- Direktur Unit A (uji)
  update user_assignments set org_node_id = 'd91b555a-f604-48e5-80fb-78b9db9d815a' where id = '661c2178-2f2b-401c-8f92-332e5c3f344e'; -- Direktur Unit B (uji)
  update user_assignments set org_node_id = 'd91b555a-f604-48e5-80fb-78b9db9d815a' where id = '889b9add-3a3e-4bf0-b47a-9928c82bbda3'; -- Manager A1 (uji)
  update user_assignments set org_node_id = '001f3984-5890-480a-ab05-70162693fcfb' where id = '4701d509-a726-4ed6-b155-40abf9ba3516'; -- Rina (Direktur)
  update user_assignments set org_node_id = '05f76c20-70fa-46c7-b8ce-159e7c0d567e' where id = 'bdd23799-0da6-42ee-bf71-353f309f2608'; -- Fajar (Koordinator)
  update user_assignments set org_node_id = '05f76c20-70fa-46c7-b8ce-159e7c0d567e' where id = '8adcd576-d03b-4a7b-ac07-c8892fe1c28d'; -- Dimas (Manager)
  update user_assignments set org_node_id = '05f76c20-70fa-46c7-b8ce-159e7c0d567e' where id = '0485e391-fe47-4806-a911-b2541b2ff010'; -- Maya (Staff)
  update user_assignments set org_node_id = '05f76c20-70fa-46c7-b8ce-159e7c0d567e' where id = '572109ff-5654-45a5-87f6-873d7a9e5aa5'; -- Andi (Notulis)
  update user_assignments set org_node_id = '7e7da817-b133-4765-a512-e3d74854fdb4' where id = '64a14966-b0ab-47f4-8a2c-1f7bb11f60e6'; -- Manager A2 (uji)
  update user_assignments set org_node_id = '2a97c174-356e-478e-99f1-daeab460cfb7' where id = '77d7a7c6-5c54-4d4e-99fc-15d6bfbe8db0'; -- Manager A3 (uji)
  update user_assignments set org_node_id = '2c1fab91-4bb8-40f7-86c8-8144cd0fde1b' where id = 'e4745781-47f3-4460-a291-615dfa51a010'; -- Siti (Koordinator, "orang luar")
  delete from user_assignments where id = '98dd8bf8-de02-49dc-a865-c2bebff9ba41'; -- Dimas punya dua penugasan; yang kedua (di [UJI] Departemen Pengujian) dilepas

  -- 5. Akun baru: penugasan di unit/departemen PRD.
  insert into user_assignments (user_id, org_node_id, position_id)
  select u.id, v.node_id, p.id
  from (values
    ('hasan.basri@yp-mms.test', '4a2bd7c1-d868-4928-b3a1-af69d6574aa1'::uuid, 'Mudir'),
    ('sari.wulandari@yp-mms.test', '4a2bd7c1-d868-4928-b3a1-af69d6574aa1'::uuid, 'Staff'),
    ('anisa.putri@yp-mms.test', '4a2bd7c1-d868-4928-b3a1-af69d6574aa1'::uuid, 'Notulis'),
    ('fatimah.azzahra@yp-mms.test', 'd91b555a-f604-48e5-80fb-78b9db9d815a'::uuid, 'Mudir'),
    ('ilham.ramadhan@yp-mms.test', 'd91b555a-f604-48e5-80fb-78b9db9d815a'::uuid, 'Staff'),
    ('yusuf.maulana@yp-mms.test', '50c99447-3997-4f74-b4b4-c971a0e17c1a'::uuid, 'Mudir'),
    ('maryam.zahra@yp-mms.test', '50c99447-3997-4f74-b4b4-c971a0e17c1a'::uuid, 'Staff'),
    ('umar.faruq@yp-mms.test', 'ef279d64-4369-4c1b-ae22-4b54530f2641'::uuid, 'Koordinator'),
    ('fikri.hakim@yp-mms.test', 'ef279d64-4369-4c1b-ae22-4b54530f2641'::uuid, 'Staff'),
    ('nurul.hidayah@yp-mms.test', '001f3984-5890-480a-ab05-70162693fcfb'::uuid, 'Notulis'),
    ('budi.santoso@yp-mms.test', '7e7da817-b133-4765-a512-e3d74854fdb4'::uuid, 'Manager'),
    ('tri.wahyuni@yp-mms.test', '7e7da817-b133-4765-a512-e3d74854fdb4'::uuid, 'Staff'),
    ('dewi.lestari@yp-mms.test', '2c1fab91-4bb8-40f7-86c8-8144cd0fde1b'::uuid, 'Kepala Divisi'),
    ('ahmad.fauzi@yp-mms.test', '1a3d3ed6-7a14-4cb9-9cd1-b223dab9759a'::uuid, 'Manager'),
    ('rizky.pratama@yp-mms.test', '1a3d3ed6-7a14-4cb9-9cd1-b223dab9759a'::uuid, 'Staff'),
    ('rahmat.hidayat@yp-mms.test', 'a1c0ceb1-6e5b-4c73-ab4c-ac1e469a402f'::uuid, 'Kepala Divisi'),
    ('lina.marlina@yp-mms.test', '2a97c174-356e-478e-99f1-daeab460cfb7'::uuid, 'Manager'),
    ('eko.prasetyo@yp-mms.test', '05f76c20-70fa-46c7-b8ce-159e7c0d567e'::uuid, 'Staff')
  ) as v(email, node_id, position)
  join auth.users u on u.email = v.email
  join positions p on p.name = v.position;
  get diagnostics v_n = row_count;
  if v_n <> 18 then raise exception 'penugasan akun baru % (seharusnya 18)', v_n; end if;

  -- 6. Node non-PRD, dari yang terdalam ke yang teratas.
  loop
    delete from org_nodes n
    where n.id not in (select id from t_keep)
      and not exists (select 1 from org_nodes c where c.parent_id = n.id);
    get diagnostics v_n = row_count;
    exit when v_n = 0;
  end loop;

  -- 7. Jenis rapat di luar PRD (tanpa rapat).
  delete from meeting_types where name not in ('Rapat Rutin', 'Rapat Koordinasi', 'Rapat Evaluasi', 'Rapat Pengambilan Keputusan', 'Rapat Khusus');

  -- Periksa hasil, lalu jalankan pemeriksaan tertunda (trigger konstrain) sebelum selesai.
  set constraints all immediate;
  select format('node=%s rapat=%s jenis_rapat=%s penugasan=%s', (select count(*) from org_nodes), (select count(*) from meetings), (select count(*) from meeting_types), (select count(*) from user_assignments)) into v_msg;
  if (select count(*) from org_nodes) <> 14 or (select count(*) from meeting_types) <> 5 or (select count(*) from meetings) <> 7 then raise exception 'hasil tidak sesuai: %', v_msg; end if;
  if dry then raise exception 'DRY-RUN OK (tidak ada yang disimpan): %', v_msg; end if;
end
$do$;
